// Whether a PR still makes the edits it was rated for, decided from Git's own objects (tt-review v15, tt-rereview v14).
// Usage: bun factory/scripts/pr-edits.ts <pr-number> [<rated-base> <rated-head>]
//        → {"base":"<merge base>","head":"<PR head on GitHub>","same":bool}, always exit 0 (the workflow reads the JSON);
//          `base` and `head` are "" when they could not be read, and `same` is false whenever anything could not be.
//
// "Same" means: the same paths (byte for byte) are added, deleted or changed, with the same mode changes, and each file
// of the new head is exactly the new base with the rated edits applied to the lines they were made on. Context is not
// compared, so main may change the lines around an edit. Rated again, although the edit may well be the same:
//   - main changed a line the PR replaces or deletes, or the lines on both sides of an insertion;
//   - Git cannot say which of repeated lines is the original (its alignment of the two bases, read from the top and
//     from the bottom, disagrees);
//   - main changed a file the PR adds or deletes, or a symlink or submodule the PR changes (a rename by the PR is both);
//   - main renamed a file the PR edits.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gh, print, readConfig } from "./lib";

type Commits = { base: string; head: string };

/** Git's output as bytes, one character each, so no byte is lost or merged on the way through a string. */
function git(cwd: string, args: string[], okExit = [0]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode === null || !okExit.includes(result.exitCode)) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString()}`);
  return result.stdout.toString("latin1");
}

type Change = { status: string; oldMode: string; newMode: string; oldId: string; newId: string };

/** The files `head` changes from `base`, by path. Renames show as a deletion and an addition. */
function changes(cwd: string, { base, head }: Commits): Map<string, Change> {
  const fields = git(cwd, ["diff-tree", "-r", "-z", "--no-renames", "--no-abbrev", base, head, "--"]).split("\0");
  const files = new Map<string, Change>();
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [oldMode, newMode, oldId, newId, status] = fields[i].slice(1).split(" ");
    files.set(fields[i + 1], { status, oldMode, newMode, oldId, newId });
  }
  return files;
}

/** A file's lines with their endings: "a\r\n" and a last line without a newline each stay what they are. */
const linesOf = (content: string): string[] => (content === "" ? [] : content.split(/(?<=\n)/));

/** `from[start, end)` became `to[toStart, toEnd)`. */
type Hunk = { start: number; end: number; toStart: number; toEnd: number };

function hunks(from: string[], to: string[]): Hunk[] {
  const dir = mkdtempSync(join(tmpdir(), "tt-edits-"));
  try {
    writeFileSync(join(dir, "from"), from.join(""), "latin1");
    writeFileSync(join(dir, "to"), to.join(""), "latin1");
    // Every option that moves a hunk is pinned, so the host's Git config cannot. Exit 1 means the files differ.
    const options = [
      "--no-index",
      "--text",
      "--unified=0",
      "--inter-hunk-context=0",
      "--diff-algorithm=myers",
      "--no-indent-heuristic",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
    ];
    // Every option that moves a hunk is pinned, so the host's Git config cannot. Exit 1 means the files differ.
    const out = git(dir, ["-c", "core.autocrlf=false", "diff", ...options, "from", "to"], [0, 1]);
    return out.split("\n").flatMap((line) => {
      const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (!header) return [];
      const [a, b, c, d] = header.slice(1).map((n) => (n === undefined ? 1 : Number(n)));
      // An empty range names the line before it; any other names its first line, counting from 1.
      const start = b === 0 ? a : a - 1;
      const toStart = d === 0 ? c : c - 1;
      return [{ start, end: start + b, toStart, toEnd: toStart + d }];
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** For each line of `from` that Git pairs with a line of `to`: which one. */
function pairs(from: string[], to: string[]): Map<number, number> {
  const paired = new Map<number, number>();
  let i = 0;
  let j = 0;
  const upTo = (end: number) => {
    while (i < end) paired.set(i++, j++);
  };
  for (const hunk of hunks(from, to)) {
    upTo(hunk.start);
    i = hunk.end;
    j = hunk.toEnd;
  }
  upTo(from.length);
  return paired;
}

/**
 * The lines main left alone: paired the same way from the top and from the bottom. A copied or removed duplicate gives two
 * different answers, so none of its lines counts.
 */
function survivors(from: string[], to: string[]): Map<number, number> {
  const down = pairs(from, to);
  // A last line without a newline would join the next one once reversed.
  const reversed = (lines: string[]) => lines.map((line) => (line.endsWith("\n") ? line : `${line}\0\n`)).toReversed();
  const up = pairs(reversed(from), reversed(to));
  return new Map([...down].filter(([i, j]) => up.get(from.length - 1 - i) === to.length - 1 - j));
}

/** Whether `head` is `base` with exactly the edits from `ratedBase` to `ratedHead`, each on the lines it was made on. */
function carries(ratedBase: string[], ratedHead: string[], base: string[], head: string[]): boolean {
  const kept = survivors(ratedBase, base);
  const rebuilt: string[] = [];
  let done = 0;
  /** Whether `head` goes on with these lines; if so they are taken. */
  const take = (lines: string[]) => {
    if (!lines.every((line, k) => head[rebuilt.length + k] === line)) return false;
    for (const line of lines) rebuilt.push(line);
    return true;
  };
  for (const { start, end, toStart, toEnd } of hunks(ratedBase, ratedHead)) {
    const added = ratedHead.slice(toStart, toEnd);
    if (end > start) {
      // The removed lines say where: all of them survived, still next to each other.
      const at = kept.get(start);
      if (at === undefined || at < done) return false;
      for (let i = start; i < end; i++) if (kept.get(i) !== at + i - start) return false;
      if (!take(base.slice(done, at)) || !take(added)) return false;
      done = at + end - start;
      continue;
    }
    // An insertion: directly after the line it followed or directly before the line it preceded, whichever main kept.
    // What main put between the two stays whole, on one side of it or the other.
    let before = start - 1;
    while (before >= 0 && !kept.has(before)) before--;
    let after = start;
    while (after < ratedBase.length && !kept.has(after)) after++;
    const low = before < 0 ? 0 : kept.get(before)! + 1;
    const high = after === ratedBase.length ? base.length : kept.get(after)!;
    if (low < done || !take(base.slice(done, low))) return false;
    const between = base.slice(low, high);
    const follows = before === start - 1 && take([...added, ...between]);
    if (!follows && !(after === start && take([...between, ...added]))) return false;
    done = high;
  }
  return take(base.slice(done)) && rebuilt.length === head.length;
}

const REGULAR = new Set(["100644", "100755"]);

/** Whether `now` makes the same edits as `rated`: see the head of this file for what that covers. Throws on unreadable commits. */
export function sameEdits(cwd: string, rated: Commits, now: Commits): boolean {
  const before = changes(cwd, rated);
  const after = changes(cwd, now);
  if (before.size !== after.size) return false;
  const blob = (id: string) => linesOf(git(cwd, ["cat-file", "blob", id]));
  return [...before].every(([path, was]) => {
    const is = after.get(path);
    if (!is || is.status !== was.status) return false;
    const modeUntouched = was.oldMode === was.newMode && is.oldMode === is.newMode;
    if (!modeUntouched && (was.oldMode !== is.oldMode || was.newMode !== is.newMode)) return false;
    if (was.oldId === is.oldId && was.newId === is.newId) return true;
    if (was.status !== "M" || ![was.oldMode, was.newMode, is.oldMode, is.newMode].every((mode) => REGULAR.has(mode))) return false;
    return carries(blob(was.oldId), blob(was.newId), blob(is.oldId), blob(is.newId));
  });
}

/** The PR's head on GitHub and where it left its base branch, with both fetched into `cwd` without moving any ref. */
function current(cwd: string, number: string): Commits {
  const { repo } = readConfig();
  const pr = gh<{ headRefOid: string; baseRefName: string }>(["pr", "view", number, "--repo", repo, "--json", "headRefOid,baseRefName"]);
  const branch = `refs/heads/${pr.baseRefName}`;
  const tip = git(cwd, ["ls-remote", "--exit-code", "origin", branch]).split("\t")[0];
  // No FETCH_HEAD and no tracking refs: a post-merge sync may be pulling this checkout.
  git(cwd, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--refmap=", "origin", branch, `refs/pull/${number}/head`]);
  return { base: git(cwd, ["merge-base", tip, pr.headRefOid]).trim(), head: pr.headRefOid };
}

if (import.meta.main) {
  const [number, ratedBase, ratedHead] = process.argv.slice(2);
  if (!/^\d+$/.test(number ?? "")) throw new Error("usage: pr-edits.ts <pr-number> [<rated-base> <rated-head>]");
  const result = { base: "", head: "", same: false };
  try {
    Object.assign(result, current(process.cwd(), number));
    if (ratedBase && ratedHead) result.same = sameEdits(process.cwd(), { base: ratedBase, head: ratedHead }, result);
  } catch (error) {
    // Rated again: the reason goes to stderr for whoever reads the step.
    console.error(error instanceof Error ? error.message : String(error));
  }
  print(result);
}
