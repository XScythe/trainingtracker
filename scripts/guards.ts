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

type Guard = { name: string; command: string[]; reads?: RegExp };

const guardCommands = (quick = false): Guard[] => [
  { name: "repo-guards", command: ["bun", "factory/scripts/repo-guards.ts", ...(quick ? ["--staged"] : [])] },
  {
    name: "raw-palette",
    command: ["bun", "scripts/raw-palette.ts"],
    reads: /^(app|src\/components)\/|^src\/theme\/raw-palette-allowlist\.json$|^scripts\/raw-palette\.ts$/,
  },
  {
    name: "ui-primitives",
    command: ["bun", "scripts/ui-primitives.ts"],
    reads: /^(app|src\/components)\/|^src\/theme\/ui-primitives-allowlist\.json$|^scripts\/(ui-primitives|source-files)\.ts$/,
  },
  {
    name: "glossary-words",
    command: ["bun", "scripts/glossary-words.ts"],
    reads: /^(app|src|tests)\/|^GLOSSARY\.md$|^scripts\/(glossary-words|source-files)\.ts$/,
  },
  { name: "gitleaks", command: [tool("gitleaks"), "git", "--no-banner", "--redact", ...gitleaksScope(quick)] },
  { name: "actionlint", command: [tool("actionlint")], reads: /^\.github\/workflows\// },
  { name: "zizmor", command: [tool("zizmor"), "--offline", "--format", "plain", ".github/workflows"], reads: /^\.github\// },
];

/** What any guard's tooling reads: the dependencies (the TypeScript parser) and this file. */
const ALWAYS = /^(package\.json|bun\.lock|scripts\/guards\.ts)$/;

/**
 * The guards a run needs. A full run (`bun run guards`, the full check, CI) runs them all. A quick run (the pre-commit
 * hook) skips each guard that reads none of the staged files: the repo-wide scans cannot change their answer on a
 * commit that touches nothing they read. Unknown staged files, or none (a quick run outside a commit), run them all.
 */
export const guardsFor = (quick: boolean, staged: string[] | null): Guard[] =>
  guardCommands(quick).filter(
    (g) =>
      !quick || staged === null || staged.length === 0 || !g.reads || staged.some((f) => ALWAYS.test(f) || (g.reads as RegExp).test(f)),
  );

const stagedFiles = (): string[] | null => {
  const r = spawnSync("git", ["diff", "--cached", "--name-only", "-z"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\0").filter(Boolean) : null;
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
  const failures = (await Promise.all(guardsFor(quick, quick ? stagedFiles() : null).map(runGuard))).filter((f) => f !== null);
  for (const f of failures) console.error(f);
  process.exit(failures.length > 0 ? 1 : 0);
}
