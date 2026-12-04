// Removes factory worktrees whose work has landed, so finished runs stop piling up checkouts.
// Keeps any worktree with uncommitted changes, ignored local files (backups, exports), touched in the last 6 hours, or whose branch still has an open PR.
// Branches are never deleted: removing a clean worktree loses nothing, since its commits stay on its branch or in the reflog.
// Usage: bun factory/scripts/prune-worktrees.ts [--dry-run]
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { gh, print, readConfig } from "./lib";

const RECENT_MS = 6 * 60 * 60 * 1000;
// Ignored paths that a fresh install or build recreates; any other ignored file may be a backup or export.
const REGENERABLE = new Set(["node_modules", ".expo", "dist", "build", "coverage", ".turbo"]);
// Newest mtime of any file under an exempt directory, so a fresh export written there still counts as recent. node_modules is dependencies only.
const newestFile = (dir: string): number => {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    try {
      newest = Math.max(newest, entry.isDirectory() ? newestFile(full) : statSync(full).mtimeMs);
    } catch {}
  }
  return newest;
};
const dryRun = process.argv.includes("--dry-run");
const { project, repo, baseBranch } = readConfig();

const git = (args: string[], cwd = project) => {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  return { ok: result.exitCode === 0, out: result.stdout.toString().trim(), err: result.stderr.toString().trim() };
};

type Worktree = { path: string; head: string; branch: string | null };

const worktrees: Worktree[] = git(["worktree", "list", "--porcelain"]).out
  .split("\n\n")
  .map((block) => {
    const field = (key: string) => block.split("\n").find((line) => line.startsWith(`${key} `))?.slice(key.length + 1);
    return { path: field("worktree") ?? "", head: field("HEAD") ?? "", branch: field("branch")?.replace("refs/heads/", "") ?? null };
  })
  .filter((tree) => tree.path !== "" && tree.path !== project);

git(["fetch", "-q", "origin", baseBranch]);

const prStates = new Map<string, string[]>();
const prsOf = (branch: string) => {
  if (!prStates.has(branch)) {
    const prs = gh<{ state: string }[]>(["pr", "list", "--repo", repo, "--head", branch, "--state", "all", "--json", "state"]) ?? [];
    prStates.set(branch, prs.map((pr) => pr.state));
  }
  return prStates.get(branch)!;
};

const lastTouched = (tree: Worktree) => {
  const gitDir = git(["rev-parse", "--absolute-git-dir"], tree.path).out;
  try {
    return statSync(join(gitDir, "index")).mtimeMs;
  } catch {
    return statSync(tree.path).mtimeMs;
  }
};

const removed: string[] = [];
const kept: { path: string; reason: string }[] = [];

for (const tree of worktrees) {
  const keep = (reason: string) => kept.push({ path: tree.path, reason });
  if (!existsSync(tree.path)) continue; // already gone; `git worktree prune` below forgets it
  const status = git(["status", "--porcelain"], tree.path);
  if (!status.ok) {
    keep(`git status failed: ${status.err}`);
    continue;
  }
  if (status.out !== "") {
    keep("uncommitted changes");
    continue;
  }
  const ignored = git(["status", "--porcelain", "--ignored"], tree.path)
    .out.split("\n")
    .filter((line) => line.startsWith("!! "))
    .map((line) => line.slice(3).replace(/\/$/, ""))
    .filter((path) => !REGENERABLE.has(path.split("/")[0]!));
  if (ignored.length > 0) {
    keep(`ignored local files git cannot restore: ${ignored.slice(0, 3).join(", ")}`);
    continue;
  }
  const exemptDirs = readdirSync(tree.path).filter((name) => REGENERABLE.has(name) && name !== "node_modules");
  const newestExempt = Math.max(0, ...exemptDirs.map((name) => newestFile(join(tree.path, name))));
  if (Date.now() - Math.max(lastTouched(tree), newestExempt) < RECENT_MS) {
    keep("touched in the last 6 hours");
    continue;
  }
  const onMain = git(["merge-base", "--is-ancestor", tree.head, `origin/${baseBranch}`]).ok;
  // A detached checkout (rework agents) counts as the PR branches whose tip contains its commit.
  const branches = tree.branch
    ? [tree.branch]
    : git(["branch", "-r", "--contains", tree.head, "--format=%(refname:short)"]).out
        .split("\n")
        .filter((ref) => ref.startsWith("origin/") && ref !== `origin/${baseBranch}`)
        .map((ref) => ref.slice("origin/".length));
  const states = branches.flatMap(prsOf);
  const landed = onMain || (states.length > 0 && !states.includes("OPEN"));
  if (!landed) {
    keep(states.includes("OPEN") ? "branch has an open PR" : "work not on main and no closed PR");
    continue;
  }
  if (dryRun) {
    removed.push(tree.path);
    continue;
  }
  const result = git(["worktree", "remove", tree.path]);
  if (!result.ok) {
    keep(`git worktree remove failed: ${result.err}`);
    continue;
  }
  removed.push(tree.path);
}

if (!dryRun) git(["worktree", "prune"]);
print({ dryRun, removed, kept });
