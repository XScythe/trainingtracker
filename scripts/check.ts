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
  // Typed for spawn(): Expo's globals, which the test project loads, make NODE_ENV required.
  return clean as NodeJS.ProcessEnv;
};

export const fullChecks: Check[] = [
  { name: "lint", command: ["bun", "run", "lint"] },
  { name: "typecheck", command: ["bun", "run", "typecheck"] },
  { name: "knip", command: ["bun", "run", "knip"] },
  { name: "format", command: ["bun", "run", "format:check"] },
  { name: "unit", command: ["bun", "run", "test:coverage"] },
  { name: "jest", command: ["bun", "run", "jest", "--coverage"] },
  { name: "factory", command: ["bun", "run", "factory:check"] },
  { name: "migrations", command: ["bun", "run", "check:migrations"] },
  { name: "expo-deps", command: ["bun", "run", "check:expo-deps"] },
  { name: "bundle", command: ["bun", "run", "check:bundle"] },
  { name: "guards", command: ["bun", "run", "guards"] },
];

/**
 * The commit a scoped check compares with: the merge base of origin/main and HEAD. Null when Git finds none (no
 * origin/main, or no shared history): the caller then selects everything, as comparing with HEAD would hide what the
 * branch has committed.
 */
export const mainBase = (cwd = process.cwd()): string | null => {
  const r = spawnSync("git", ["merge-base", "origin/main", "HEAD"], { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() || null : null;
};

/**
 * `env` with Git writing new objects under `dir` and still reading the repository's: what a check snapshots of the
 * working tree, unstaged and untracked files included, goes when `dir` does.
 */
export const scratchObjects = (cwd: string, dir: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const real = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-path", "objects"], { cwd, env, encoding: "utf8" });
  if (real.status !== 0) throw new Error(`git rev-parse --git-path objects: ${real.stderr || real.error?.message}`);
  const objects = path.join(dir, "objects");
  fs.mkdirSync(path.join(objects, "info"), { recursive: true });
  fs.writeFileSync(path.join(objects, "info/alternates"), real.stdout);
  return { ...env, GIT_OBJECT_DIRECTORY: objects };
};

const gitLines = (...args: string[]) => {
  const r = spawnSync("git", args, { encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\n").filter(Boolean) : [];
};

/** What a quick check is scoped to; null when the branch cannot be compared with main. */
const changedFiles = (mergeBase: string | null): string[] | null => {
  if (!mergeBase) return null;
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
const touchedPaths = (mergeBase: string | null): string[] | null => {
  if (!mergeBase) return null;
  const diff = gitFields("diff", "--name-status", "-M", mergeBase);
  const untracked = gitFields("ls-files", "--others", "--exclude-standard");
  return diff && untracked ? [...new Set([...nameStatusPaths(diff), ...untracked])] : null;
};

// Files that never reach the Android bundle. A full check whose changes are all of these skips the bundle step (about
// two minutes); anything else, no detected changes, or main in CI builds it.
const OUTSIDE_BUNDLE = /^(factory\/|docs\/|\.github\/|\.maestro\/|\.claude\/)|\.md$/;

export const bundleNeeded = (files: string[], env: Record<string, string | undefined> = process.env): boolean =>
  env.GITHUB_REF === "refs/heads/main" || files.length === 0 || !files.every((f) => OUTSIDE_BUNDLE.test(f));

// The screen tests cost about 250 CPU-seconds in full. On this shared host the full check runs only the ones the
// branch's changes reach, without the coverage gates; CI runs all of them with coverage.
//
// "Reach" is Jest's import graph, so it is trusted only for source files under app/, src/ and tests/ that still exist,
// and for files no screen test reads (OUTSIDE_BUNDLE). Any other touched path (migrations the tests read from disk,
// config, the lockfile, the transformer, a deleted module) or an unknown change set runs every screen test.
const IN_JEST_GRAPH = /^(app|src|tests)\/.+\.tsx?$/;

const jestGraphCovers = (file: string) => OUTSIDE_BUNDLE.test(file) || (IN_JEST_GRAPH.test(file) && fs.existsSync(file));

const allJest: Check = { name: "jest", command: ["bun", "run", "jest"] };
// A local check's factory tests are the ones scripts/factory-tests.ts finds the branch reaches, or all of them.
const reachedFactory: Check = { name: "factory", command: ["bun", "run", "factory:changed"] };
const allFactory: Check = { name: "factory", command: ["bun", "run", "factory:changed", "--all"] };
const affectedJest: Check = {
  name: "jest",
  command: ["bun", "run", "jest", "--changedSince=origin/main", "--passWithNoTests"],
};

// The unit tests' coverage gates are on src/domain and src/data (scripts/coverage-gates.ts): a change there runs them all
// with coverage, so a gate a change breaks fails before the push and not in CI.
const UNIT_GATED = /^src\/(domain|data)\//;
const unitGraphCovers = (file: string) =>
  OUTSIDE_BUNDLE.test(file) || (IN_JEST_GRAPH.test(file) && !UNIT_GATED.test(file) && fs.existsSync(file));
const affectedUnit = (base: string): Check => ({
  name: "unit",
  command: ["bun", "run", "test:unit", `--changed=${base}`, "--pass-with-no-tests"],
});

// The inputs of the checks that look at one corner of the repo: a local full check whose changes miss them skips them.
const MIGRATION_INPUTS =
  /^drizzle\/|^src\/data\/schema\.ts$|^drizzle\.config\.ts$|^scripts\/(check-migrations|migration-[\w-]+)\.ts$|^(package\.json|bun\.lock)$/;
const EXPO_DEP_INPUTS = /^(package\.json|bun\.lock|app\.json|app\.config\.\w+)$/;
const KNIP_INPUTS = /\.(js|jsx|ts|tsx|mjs|cjs|mts)$|^(package\.json|knip\.jsonc)$/;

// `base` is what Bun's `--changed=<ref>` (lint, format, unit) compares with. Bun diffs against the ref itself, so
// `origin/main` would also pick up what main changed since the branch left it; main() passes the merge base (`mainBase`).

/**
 * A full check runs every check in CI. Locally (the pre-push hook on this shared host) each check runs only as far as
 * the branch's changes reach it: CI still runs all of it, with coverage, before anything merges. An unknown or empty
 * change set runs everything.
 */
export const fullChecksFor = (
  files: string[] | null,
  env: Record<string, string | undefined> = process.env,
  base = "origin/main",
): Check[] => {
  const checks = files === null || bundleNeeded(files, env) ? fullChecks : fullChecks.filter((c) => c.name !== "bundle");
  // CI runs the slowest in jobs of their own (check.yml), as all of them together keep its four cores busy.
  const elsewhere = env.TT_CHECK_SKIP?.split(" ") ?? [];
  if (env.CI === "true") return checks.filter((c) => !elsewhere.includes(c.name));
  // No change set, or none Git can name (a branch at main's tip): run everything, as `bundleNeeded` does.
  if (files === null || files.length === 0) return checks.map((c) => (c.name === "jest" ? allJest : c.name === "factory" ? allFactory : c));
  const jest = files.every(jestGraphCovers) ? affectedJest : allJest;
  const unit = files.every(unitGraphCovers) ? affectedUnit(base) : null;
  return checks.flatMap((c): Check[] => {
    if (c.name === "jest") return [jest];
    if (c.name === "unit") return [unit ?? c];
    if (c.name === "factory") return [reachedFactory];
    if (c.name === "migrations") return files.some((f) => MIGRATION_INPUTS.test(f)) ? [c] : [];
    if (c.name === "expo-deps") return files.some((f) => EXPO_DEP_INPUTS.test(f)) ? [c] : [];
    if (c.name === "knip") return files.some((f) => KNIP_INPUTS.test(f)) ? [c] : [];
    return [c];
  });
};

/** Null `files`: what the branch changed is unknown, so every step runs over everything. */
export const quickChecks = (files: string[] | null, base = "origin/main"): Check[] => {
  const lintable = files?.filter((f) => /\.(js|jsx|ts|tsx|mjs|cjs|mts)$/.test(f)) ?? [];
  const checks: Check[] = [];
  if (files === null) checks.push({ name: "lint", command: ["bun", "run", "lint"] });
  // `bun lint --changed` picks the files itself: changed, staged, unstaged and untracked, less what .oxlintrc.json ignores.
  else if (lintable.length > 0) checks.push({ name: "lint", command: ["bun", "run", "lint", `--changed=${base}`] });
  checks.push({ name: "typecheck", command: ["bun", "run", "typecheck"] });
  checks.push({ name: "format", command: ["bun", "run", "format:check", ...(files ? [`--changed=${base}`] : [])] });
  checks.push(files ? affectedUnit(base) : { name: "unit", command: ["bun", "run", "test:unit"] });
  checks.push(files ? affectedJest : allJest);
  checks.push({ name: "guards", command: ["bun", "run", "guards", "--quick"] });
  // knip (about 15 s) finds what a scoped lint cannot: an export, file, dependency or binary left unused or unlisted.
  if (files === null || lintable.length > 0 || files.some((f) => f === "package.json" || f === "knip.jsonc"))
    checks.push({ name: "knip", command: ["bun", "run", "knip"] });
  checks.push(reachedFactory);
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
    const [program = "", ...args] = check.command;
    const child = spawn(program, args, {
      env: checkEnv(),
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
  const timings = results.map((r) => `${r.name} ${r.ms === 0 ? "cached" : `${(r.ms / 1000).toFixed(1)}s`}`).join(", ");
  const status = failed.length === 0 ? "check ok" : `check FAILED (${failed.map((r) => r.name).join(", ")})`;
  parts.push(`${status} in ${(totalMs / 1000).toFixed(1)}s (${timings})`);
  return { text: parts.join("\n\n"), ok: failed.length === 0 };
};

/**
 * The working tree's content as a tree hash (tracked and untracked files, through a scratch index and object store, so
 * the real ones are untouched), or null when Git cannot say. Two full checks of the same tree get the same result.
 */
const treeKey = (): string | null => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "trainingtracker-check-tree-"));
  try {
    const index = { ...checkEnv(), GIT_INDEX_FILE: path.join(scratch, "index") };
    const env = scratchObjects(process.cwd(), scratch, index);
    const git = (...args: string[]) => spawnSync("git", args, { env, encoding: "utf8" });
    if (git("read-tree", "HEAD").status !== 0 || git("add", "-A").status !== 0) return null;
    const tree = git("write-tree");
    return tree.status === 0 ? tree.stdout.trim() : null;
  } catch {
    return null;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
};

const CACHE_DIR = process.env.TT_CHECK_CACHE_DIR ?? path.join(os.tmpdir(), "trainingtracker-check-cache");
// gitleaks scans commits, not only the tree, so guards always runs. The factory tests read Git state the tree does not
// hold (the index, origin/main), and keep their own cache (scripts/factory-tests.ts).
const UNCACHED = new Set(["guards", "factory"]);
const CACHE_DAYS = 7;

/** Where a passed full check of this tree is recorded; the command is part of the key, so a changed check reruns. */
const cacheFile = (tree: string, check: Check): string =>
  path.join(
    CACHE_DIR,
    `${tree}-${check.name}-${new Bun.CryptoHasher("sha256").update(check.command.join("\0")).digest("hex").slice(0, 12)}.ok`,
  );

const pruneCache = () => {
  const cutoff = Date.now() - CACHE_DAYS * 86_400_000;
  for (const name of fs.existsSync(CACHE_DIR) ? fs.readdirSync(CACHE_DIR) : []) {
    const file = path.join(CACHE_DIR, name);
    if (fs.statSync(file).mtimeMs < cutoff) fs.rmSync(file, { force: true });
  }
};

/**
 * A full check skips each check that already passed on this exact tree (outside CI): a push after a fix reruns only
 * what failed, and a rework round or a second push of the same commit reruns nothing. TT_CHECK_NO_CACHE=1 runs all.
 */
const runCached = async (checks: Check[], tree: string | null): Promise<CheckResult[]> => {
  if (tree === null) return Promise.all(checks.map(runCheck));
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  pruneCache();
  return Promise.all(
    checks.map(async (check) => {
      if (UNCACHED.has(check.name)) return runCheck(check);
      const file = cacheFile(tree, check);
      if (fs.existsSync(file)) return { ...check, code: 0, output: fs.readFileSync(file, "utf8"), ms: 0 };
      const result = await runCheck(check);
      // Keep only the summary lines a passing check prints, so a cached pass reports the same summary.
      if (result.code === 0)
        fs.writeFileSync(
          file,
          result.output
            .split("\n")
            .filter((l) => l.startsWith("summary: "))
            .join("\n"),
        );
      return result;
    }),
  );
};

const main = async (quick: boolean) => {
  const base = mainBase();
  const checks = quick
    ? quickChecks(changedFiles(base), base ?? undefined)
    : fullChecksFor(touchedPaths(base), process.env, base ?? undefined);
  const start = Date.now();
  const cache = !quick && !process.env.CI && !process.env.TT_CHECK_NO_CACHE;
  const results = await runCached(checks, cache ? treeKey() : null);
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
