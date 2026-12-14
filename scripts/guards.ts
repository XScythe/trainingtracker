import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const toolBinDir = (cwd: string): string => {
  const r = spawnSync("git", ["-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
  return r.status === 0 ? path.join(r.stdout.trim(), "tools/bin") : path.join(cwd, ".tools/bin");
};

const binDir = toolBinDir(process.cwd());
const tool = (name: string) => (fs.existsSync(path.join(binDir, name)) ? path.join(binDir, name) : name);

const hasOriginMain = () => spawnSync("git", ["rev-parse", "--verify", "-q", "origin/main"]).status === 0;

/** Commits on origin/main were scanned when they landed; locally only the commits being pushed need it. CI scans all history. */
export const gitleaksScope = (quick: boolean, env: Record<string, string | undefined> = process.env, onMain = hasOriginMain): string[] => {
  if (quick) return ["--staged"];
  return !env.CI && onMain() ? ["--log-opts=origin/main..HEAD"] : [];
};

// `reads`: the paths that can change a scan's answer; a guard without it is never skipped.
type Guard = { name: string; command: string[]; reads?: RegExp };

const guardCommands = (quick = false): Guard[] => [
  { name: "repo-guards", command: ["bun", "factory/scripts/repo-guards.ts", ...(quick ? ["--staged"] : [])] },
  {
    name: "raw-palette",
    command: ["bun", "scripts/raw-palette.ts"],
    // It loads tailwind.config.js, which loads the design tokens.
    reads: /^(app|src\/components)\/|^src\/theme\/(raw-palette-allowlist|tokens)\.json$|^tailwind\.config\.js$|^scripts\/raw-palette\.ts$/,
  },
  {
    name: "ui-primitives",
    command: ["bun", "scripts/ui-primitives.ts"],
    // source-files.ts asks Git which files there are, so an ignore file anywhere changes what is read.
    reads:
      /^(app|src\/components)\/|^src\/theme\/ui-primitives-allowlist\.json$|^scripts\/(ui-primitives|source-files)\.ts$|(^|\/)\.gitignore$/,
  },
  {
    name: "glossary-words",
    command: ["bun", "scripts/glossary-words.ts"],
    reads: /^(app|src|tests)\/|^GLOSSARY\.md$|^scripts\/(glossary-words|source-files)\.ts$|(^|\/)\.gitignore$/,
  },
  { name: "gitleaks", command: [tool("gitleaks"), "git", "--no-banner", "--redact", ...gitleaksScope(quick)] },
  // Cheap (0.02 s and 0.7 s), and their config and local actions can sit in several places: never skipped.
  { name: "actionlint", command: [tool("actionlint")] },
  { name: "zizmor", command: [tool("zizmor"), "--offline", "--format", "plain", ".github/workflows"] },
];

/** What every scan's run reads: the packages, how Bun resolves and starts a script, and this file. */
const EVERY_SCAN = /(^|\/)(package\.json|tsconfig\.json|bunfig\.toml)$|^bun\.lock$|^scripts\/guards\.ts$/;

/**
 * The guards a run needs. A full run (`bun run guards`, the full check, CI) runs them all. A quick run (the pre-commit
 * hook and `check:quick`) skips each source scan that reads none of the changed paths: it cannot answer differently
 * from main. Unknown changes, or none, run them all.
 */
export const guardsFor = (quick: boolean, changed: string[] | null): Guard[] =>
  guardCommands(quick).filter(
    (g) =>
      !quick ||
      changed === null ||
      changed.length === 0 ||
      !g.reads ||
      changed.some((f) => EVERY_SCAN.test(f) || (g.reads as RegExp).test(f)),
  );

/**
 * Every path that differs from the merge base with origin/main (HEAD without one) in the index or the working tree,
 * committed, staged, unstaged or untracked, with both sides of a rename: the scans read the working tree, not the commit.
 * Null when Git cannot say.
 */
const changedPaths = (): string[] | null => {
  const run = (args: string[]) => spawnSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const base = run(["merge-base", hasOriginMain() ? "origin/main" : "HEAD", "HEAD"]);
  if (base.status !== 0) return null;
  const diff = ["diff", "--name-only", "--no-renames", "-z"];
  const lists = [
    [...diff, base.stdout.trim()],
    [...diff, "--cached", base.stdout.trim()],
    ["ls-files", "--others", "--exclude-standard", "-z"],
  ].map(run);
  if (lists.some((r) => r.status !== 0)) return null;
  return [...new Set(lists.flatMap((r) => r.stdout.split("\0").filter(Boolean)))];
};

/** Runs a guard; resolves to its failure report, or null when it passed. */
const runGuard = (g: Guard): Promise<string | null> =>
  new Promise((resolve) => {
    const [program = "", ...args] = g.command;
    let output = "";
    const child = spawn(program, args);
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (e) => resolve(`✗ ${g.name}: ${e.message}. Run scripts/setup-tools.sh`));
    child.on("close", (code) => resolve(code === 0 ? null : `✗ ${g.name} failed\n${output}`));
  });

if (import.meta.main) {
  if (!["gitleaks", "actionlint", "zizmor"].every((n) => fs.existsSync(path.join(binDir, n)))) {
    spawnSync("bash", [path.resolve(__dirname, "setup-tools.sh")], { stdio: "inherit" });
  }
  const quick = process.argv.includes("--quick");
  // Each guard is its own process reading the repo; they run side by side.
  const failures = (await Promise.all(guardsFor(quick, quick ? changedPaths() : null).map(runGuard))).filter((f) => f !== null);
  for (const f of failures) console.error(f);
  process.exit(failures.length > 0 ? 1 : 0);
}
