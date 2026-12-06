import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

type Check = { name: string; command: string[] };

type CheckResult = {
  name: string;
  command: string[];
  code: number;
  output: string;
  ms: number;
};

const OUTPUT_CAP_LINES = 40;

// Git hooks run with GIT_DIR, GIT_INDEX_FILE and friends pointing at the real repository. A check (or a test that
// creates a scratch repo) inheriting them would read and write the real repo instead: it set core.bare and
// core.hooksPath on the shared clone. `git rev-parse --local-env-vars` lists exactly those variables.
const repoLocalGitVars = (): string[] => {
  const r = spawnSync("git", ["rev-parse", "--local-env-vars"], {
    encoding: "utf8",
  });
  return r.status === 0
    ? r.stdout.split("\n").filter(Boolean)
    : ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_PREFIX", "GIT_OBJECT_DIRECTORY"];
};

export const checkEnv = (env: Record<string, string | undefined> = process.env, drop: string[] = repoLocalGitVars()) => {
  const clean: Record<string, string | undefined> = {
    ...env,
    FORCE_COLOR: "0",
  };
  for (const name of drop) delete clean[name];
  return clean;
};

export const fullChecks: Check[] = [
  { name: "lint", command: ["bun", "run", "lint"] },
  { name: "typecheck", command: ["bun", "run", "typecheck"] },
  { name: "knip", command: ["bun", "run", "knip"] },
  { name: "format", command: ["bun", "run", "format:check"] },
  { name: "vitest", command: ["bun", "run", "vitest", "run", "--coverage"] },
  { name: "jest", command: ["bun", "run", "jest", "--coverage"] },
  { name: "factory", command: ["bun", "run", "factory:check"] },
  { name: "migrations", command: ["bun", "run", "check:migrations"] },
  { name: "expo-deps", command: ["bun", "run", "check:expo-deps"] },
  { name: "bundle", command: ["bun", "run", "check:bundle"] },
  { name: "guards", command: ["bun", "run", "guards"] },
];

const gitLines = (...args: string[]) => {
  const r = spawnSync("git", args, { encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\n").filter(Boolean) : [];
};

const changedFiles = (): string[] => {
  const base = spawnSync("git", ["rev-parse", "--verify", "-q", "origin/main"]).status === 0 ? "origin/main" : "HEAD";
  const mergeBase = gitLines("merge-base", base, "HEAD")[0] ?? base;
  return [
    ...new Set([
      ...gitLines("diff", "--name-only", "--diff-filter=d", mergeBase),
      ...gitLines("ls-files", "--others", "--exclude-standard"),
    ]),
  ];
};

const gitFields = (...args: string[]): string[] | null => {
  const r = spawnSync("git", ["-c", "core.quotePath=false", ...args, "-z"], {
    encoding: "utf8",
  });
  return r.status === 0 ? r.stdout.split("\0").filter(Boolean) : null;
};

/** Every path in `git diff --name-status -z` output: both sides of a rename or copy, and deleted paths. */
export const nameStatusPaths = (fields: string[]): string[] => {
  const paths: string[] = [];
  for (let i = 0; i < fields.length;) {
    const sides = /^[RC]/.test(fields[i] ?? "") ? 2 : 1;
    paths.push(...fields.slice(i + 1, i + 1 + sides));
    i += 1 + sides;
  }
  return paths;
};

/**
 * Every path the branch and the working tree touch since the merge base: what exists now, what was deleted, and where a
 * rename came from. Null when Git cannot say, so the caller builds rather than guesses.
 */
const touchedPaths = (): string[] | null => {
  const base = spawnSync("git", ["rev-parse", "--verify", "-q", "origin/main"]).status === 0 ? "origin/main" : "HEAD";
  const mergeBase = gitLines("merge-base", base, "HEAD")[0] ?? base;
  const diff = gitFields("diff", "--name-status", "-M", mergeBase);
  const untracked = gitFields("ls-files", "--others", "--exclude-standard");
  return diff && untracked ? [...new Set([...nameStatusPaths(diff), ...untracked])] : null;
};

// Files that never reach the Android bundle. A full check whose changes are all of these skips the bundle step (about
// two minutes); anything else, no detected changes, or main in CI builds it.
const OUTSIDE_BUNDLE = /^(factory\/|docs\/|\.github\/|\.maestro\/|\.claude\/)|\.md$/;

export const bundleNeeded = (files: string[], env: Record<string, string | undefined> = process.env): boolean =>
  env.GITHUB_REF === "refs/heads/main" || files.length === 0 || !files.every((f) => OUTSIDE_BUNDLE.test(f));

const fullChecksFor = (files: string[] | null): Check[] =>
  files === null || bundleNeeded(files) ? fullChecks : fullChecks.filter((c) => c.name !== "bundle");

export const quickChecks = (files: string[]): Check[] => {
  const lintable = files.filter((f) => /\.(js|jsx|ts|tsx|mjs|cjs|mts)$/.test(f));
  const checks: Check[] = [];
  if (lintable.length > 0)
    checks.push({
      name: "lint",
      command: ["bun", "run", "oxlint", "--type-aware", "--no-error-on-unmatched-pattern", ...lintable],
    });
  checks.push({ name: "typecheck", command: ["bun", "run", "typecheck"] });
  checks.push({ name: "format", command: ["bun", "run", "format:changed"] });
  checks.push({
    name: "vitest",
    command: ["bun", "run", "vitest", "run", "--changed", "origin/main", "--passWithNoTests"],
  });
  checks.push({
    name: "jest",
    command: ["bun", "run", "jest", "--changedSince=origin/main", "--passWithNoTests"],
  });
  checks.push({ name: "guards", command: ["bun", "run", "guards", "--quick"] });
  if (files.some((f) => f.startsWith("factory/") || f === "scripts/check.ts"))
    checks.push({ name: "factory", command: ["bun", "run", "factory:check"] });
  return checks;
};

const capOutput = (output: string, maxLines = OUTPUT_CAP_LINES): string => {
  const lines = output.trimEnd().split("\n");
  if (lines.length <= maxLines) return lines.join("\n");
  return [...lines.slice(0, maxLines), `... ${lines.length - maxLines} more lines hidden`].join("\n");
};

const runCheck = (check: Check): Promise<CheckResult> =>
  new Promise((resolve) => {
    const start = Date.now();
    let output = "";
    const child = spawn(check.command[0], check.command.slice(1), {
      env: checkEnv() as NodeJS.ProcessEnv,
    });
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (e) =>
      resolve({
        ...check,
        code: 127,
        output: String(e),
        ms: Date.now() - start,
      }),
    );
    child.on("close", (code) => resolve({ ...check, code: code ?? 1, output, ms: Date.now() - start }));
  });

const report = (results: CheckResult[], totalMs: number): { text: string; ok: boolean } => {
  const failed = results.filter((r) => r.code !== 0);
  const parts: string[] = [];
  for (const r of failed) {
    parts.push(`✗ ${r.name} failed. Re-run: ${r.command.join(" ")}\n${capOutput(r.output)}`);
  }
  const summaries = results.flatMap((r) =>
    r.code === 0
      ? r.output
          .split("\n")
          .filter((l) => l.startsWith("summary: "))
          .map((l) => l.slice("summary: ".length))
      : [],
  );
  if (summaries.length > 0) parts.push(summaries.join("\n"));
  const timings = results.map((r) => `${r.name} ${(r.ms / 1000).toFixed(1)}s`).join(", ");
  const status = failed.length === 0 ? "check ok" : `check FAILED (${failed.map((r) => r.name).join(", ")})`;
  parts.push(`${status} in ${(totalMs / 1000).toFixed(1)}s (${timings})`);
  return { text: parts.join("\n\n"), ok: failed.length === 0 };
};

const main = async (quick: boolean) => {
  const checks = quick ? quickChecks(changedFiles()) : fullChecksFor(touchedPaths());
  const start = Date.now();
  const results = await Promise.all(checks.map(runCheck));
  const { text, ok } = report(results, Date.now() - start);
  (ok ? console.log : console.error)(text);
  return ok ? 0 : 1;
};

type Locks = [string, ...string[]];
const CHECK_LOCK = path.join(os.tmpdir(), "trainingtracker-check.lock");
const quickLock = (slot: number) => path.join(os.tmpdir(), `trainingtracker-check-quick-${slot}.lock`);
const QUICK_LOCKS: Locks = [quickLock(1), quickLock(2)];
const BUSY = 75;

/**
 * Parallel agents on one machine each run checks; run together they starve each other until tests time out. Full
 * checks therefore take turns on a machine-wide flock, and quick checks share two slots. CI does not queue.
 * Returns the lock files to try in order (the first is waited on when all are busy).
 */
export const queueLocks = (
  args: string[],
  env: Record<string, string | undefined> = process.env,
  hasFlock = spawnSync("flock", ["--version"]).status === 0,
): Locks | null => {
  if (env.CI || env.TT_CHECK_LOCKED || !hasFlock) return null;
  return args.includes("--quick") ? QUICK_LOCKS : [CHECK_LOCK];
};

/** The command that runs this check again holding `lock`. */
export const queueCommand = (lock: string, argv = process.argv): [string, ...string[]] => [
  "flock",
  "-E",
  String(BUSY),
  lock,
  process.execPath,
  ...argv.slice(1),
];

const runQueued = (locks: Locks): number => {
  const env = { ...process.env, TT_CHECK_LOCKED: "1" };
  for (const lock of locks) {
    const [cmd, ...rest] = queueCommand(lock);
    const tried = spawnSync(cmd, ["-n", ...rest], { stdio: "inherit", env });
    if (tried.status !== BUSY) return tried.status ?? 1;
  }
  console.log("check: other checks are running on this machine; waiting for one to finish");
  const [cmd, ...rest] = queueCommand(locks[0]);
  return spawnSync(cmd, rest, { stdio: "inherit", env }).status ?? 1;
};

/**
 * Outside CI, checks run below agents, T3 and interactive work: nice 10 for CPU, the idle I/O class for disk. Every
 * check process inherits both. Best effort: a missing `ionice` or a refused change leaves the defaults.
 */
const lowerPriority = (env: Record<string, string | undefined> = process.env) => {
  if (env.CI) return;
  try {
    if (os.getPriority() < 10) os.setPriority(10);
  } catch {
    // not permitted: run at the inherited priority
  }
  spawnSync("ionice", ["-c", "3", "-p", String(process.pid)], { stdio: "ignore" });
};

/** Without node_modules every check fails at once with "Script not found" and exit 127; say the one fix instead. */
export const missingInstall = (dir = process.cwd()): string | null => {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as Record<string, Record<string, string> | undefined>;
  const declared = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length > 0;
  return declared && !fs.existsSync(path.join(dir, "node_modules"))
    ? "check: node_modules is missing. Run `bun install`, then check again."
    : null;
};

if (import.meta.main) {
  const missing = missingInstall();
  if (missing) {
    console.error(missing);
    process.exit(1);
  }
  lowerPriority();
  const locks = queueLocks(process.argv.slice(2));
  process.exit(locks ? runQueued(locks) : await main(process.argv.includes("--quick")));
}
