// A PR in two states, in real Git, for tests of what a rating survives: a bare origin holding `main` and
// `refs/pull/1/head`, a clone standing in for the root checkout the workflow runs commands in, and a `gh` on PATH that
// answers `pr view` and `pr diff` from the origin.
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Call } from "./workflow-harness";

/** A whole tree: path to content, an executable file, or a symlink. */
export type Tree = Record<string, string | Uint8Array | { executable: string } | { link: string }>;
export type PrStates = {
  /** main when the PR was first rated. */
  base: Tree;
  /** The PR head that was rated. */
  rated: Tree;
  /** main afterwards; `base` when it did not move. */
  baseNow?: Tree;
  /** The PR head now: a rework commit, or a merge of the moved main. */
  now: Tree;
};

// Hooks export GIT_DIR and friends; fixtures must not inherit them or they would act on the real repo.
const env = (extra: Record<string, string> = {}) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  ...extra,
});

const GH = `#!/bin/sh
head=$(git -C "$FAKE_ORIGIN" rev-parse refs/pull/1/head) || exit 1
case "$1 $2" in
  "pr view") printf '{"headRefOid":"%s","baseRefName":"main"}\\n' "$head" ;;
  "pr diff") git -C "$FAKE_ORIGIN" diff "$(git -C "$FAKE_ORIGIN" merge-base refs/heads/main "$head")" "$head" ;;
  *) exit 1 ;;
esac
`;

export function prRepo(states: PrStates) {
  const dir = mkdtempSync(join(tmpdir(), "tt-pr-"));
  const origin = join(dir, "origin.git");
  const author = join(dir, "author");
  const root = join(dir, "root");
  const git = (cwd: string, ...args: string[]): string => {
    const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe", env: env() });
    if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString()}`);
    return result.stdout.toString().trim();
  };
  const commit = (tree: Tree, ...parents: string[]): string => {
    for (const name of readdirSync(author)) if (name !== ".git") rmSync(join(author, name), { recursive: true, force: true });
    for (const [path, file] of Object.entries(tree)) {
      const target = join(author, path);
      mkdirSync(dirname(target), { recursive: true });
      if (typeof file === "string" || file instanceof Uint8Array) writeFileSync(target, file);
      else if ("link" in file) symlinkSync(file.link, target);
      else {
        writeFileSync(target, file.executable);
        chmodSync(target, 0o755);
      }
    }
    git(author, "add", "-A");
    const written = git(author, "write-tree");
    return git(author, "commit-tree", written, "-m", "state", ...parents.flatMap((p) => ["-p", p]));
  };

  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "init", "-q", "-b", "main", author);
  git(author, "remote", "add", "origin", origin);
  const publish = (main: string, head: string) =>
    git(author, "push", "-qf", "origin", `${main}:refs/heads/main`, `${head}:refs/pull/1/head`);
  const base = commit(states.base);
  const rated = commit(states.rated, base);
  publish(base, rated);
  git(dir, "clone", "-q", origin, root);
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin", "gh"), GH);
  chmodSync(join(dir, "bin", "gh"), 0o755);

  const main = states.baseNow ? commit(states.baseNow, base) : base;
  const head = commit(states.now, rated, ...(main === base ? [] : [main]));
  return {
    root,
    commits: { rated: { base, head: rated }, now: { base: main, head } },
    /** The PR moves on: main to `baseNow`, the head to `now`. */
    advance: () => void publish(main, head),
    /** The PR's own lines relative to main, without context: its `-` and `+` lines. */
    editLines: (state: { base: string; head: string }, context: number) =>
      git(author, "diff", `-U${context}`, state.base, state.head)
        .split("\n")
        .filter((line) => !/^(index |@@)/.test(line))
        .join("\n"),
    /** Runs a command the workflow started, in the root checkout. `bun` is `/bin/echo` where the workflow was loaded. */
    run: ({ command, args }: Call): string | Error => {
      const argv = command === "/bin/echo" ? [process.execPath, ...args] : [command, ...args];
      const result = Bun.spawnSync(argv, {
        cwd: root,
        stdout: "pipe",
        stderr: "pipe",
        env: env({ PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_ORIGIN: origin }),
      });
      return result.exitCode === 0 ? result.stdout.toString().trim() : new Error(result.stderr.toString());
    },
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}
