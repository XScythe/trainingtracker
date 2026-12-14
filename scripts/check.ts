import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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

// The screen tests cost about 250 CPU-seconds in full. On this shared host the full check runs only the ones the
// branch's changes reach, without the coverage gates; CI runs all of them with coverage.
//
// "Reach" is Jest's import graph, so it is trusted only for source files under app/, src/ and tests/ that still exist,
// and for files no screen test reads (OUTSIDE_BUNDLE). Any other touched path (migrations the tests read from disk,
// config, the lockfile, the transformer, a deleted module) or an unknown change set runs every screen test.
const IN_JEST_GRAPH = /^(app|src|tests)\/.+\.tsx?$/;

const jestGraphCovers = (file: string) => OUTSIDE_BUNDLE.test(file) || (IN_JEST_GRAPH.test(file) && fs.existsSync(file));

const allJest: Check = { name: "jest", command: ["bun", "run", "jest"] };
const affectedJest: Check = {
  name: "jest",
  command: ["bun", "run", "jest", "--changedSince=origin/main", "--passWithNoTests"],
};

// The unit tests' coverage gates are on src/domain and src/data (vitest.config.mts): a change there runs them all with
// coverage, so a gate a change breaks fails before the push and not in CI.
const VITEST_GATED = /^src\/(domain|data)\//;
const vitestGraphCovers = (file: string) =>
  OUTSIDE_BUNDLE.test(file) || (IN_JEST_GRAPH.test(file) && !VITEST_GATED.test(file) && fs.existsSync(file));
const affectedVitest: Check = {
  name: "vitest",
  command: ["bun", "run", "vitest", "run", "--changed", "origin/main", "--passWithNoTests"],
};

// What the factory tests never read: app code, docs and Maestro flows. They do read the migrations and the schema (the
// migration checks), root config and node_modules (the tooling tests); any of those, or anything else, runs them all.
const FACTORY_NEVER_READS = /^(app|tests|assets|docs|\.maestro)\/|^src\/(?!data\/schema\.ts$)|\.md$/;
const SCRIPT = /^(factory\/scripts|scripts)\/[^/]+\.ts$/;

// The factory tests start processes, which a loaded host makes slower than bun's 5 s default; `factory:check` passes the same.
const FACTORY_TEST = ["bun", "test", "--timeout", "60000"];

/** The factory check a local full check runs: all of it, the tests the changed scripts reach, or none. */
const factoryCheck = (files: string[]): Check | null => {
  const reached = factoryTests(files);
  if (reached === "all" || !files.every((f) => FACTORY_NEVER_READS.test(f) || SCRIPT.test(f)))
    return { name: "factory", command: ["bun", "run", "factory:check"] };
  return reached.length > 0 ? { name: "factory", command: [...FACTORY_TEST, ...reached] } : null;
};

// The inputs of the checks that look at one corner of the repo: a local full check whose changes miss them skips them.
const MIGRATION_INPUTS =
  /^drizzle\/|^src\/data\/schema\.ts$|^drizzle\.config\.ts$|^scripts\/(check-migrations|migration-[\w-]+)\.ts$|^(package\.json|bun\.lock)$/;
const EXPO_DEP_INPUTS = /^(package\.json|bun\.lock|app\.json|app\.config\.\w+)$/;
const KNIP_INPUTS = /\.(js|jsx|ts|tsx|mjs|cjs|mts)$|^(package\.json|knip\.jsonc)$/;

/**
 * A full check runs every check in CI. Locally (the pre-push hook on this shared host) each check runs only as far as
 * the branch's changes reach it: CI still runs all of it, with coverage, before anything merges. An unknown or empty
 * change set runs everything.
 */
export const fullChecksFor = (files: string[] | null, env: Record<string, string | undefined> = process.env): Check[] => {
  const checks = files === null || bundleNeeded(files, env) ? fullChecks : fullChecks.filter((c) => c.name !== "bundle");
  if (env.CI === "true") return checks;
  // No change set, or none Git can name (a branch at main's tip): run everything, as `bundleNeeded` does.
  if (files === null || files.length === 0) return checks.map((c) => (c.name === "jest" ? allJest : c));
  const jest = files.every(jestGraphCovers) ? affectedJest : allJest;
  const vitest = files.every(vitestGraphCovers) ? affectedVitest : null;
  const factory = factoryCheck(files);
  return checks.flatMap((c): Check[] => {
    if (c.name === "jest") return [jest];
    if (c.name === "vitest") return [vitest ?? c];
    if (c.name === "factory") return factory ? [factory] : [];
    if (c.name === "migrations") return files.some((f) => MIGRATION_INPUTS.test(f)) ? [c] : [];
    if (c.name === "expo-deps") return files.some((f) => EXPO_DEP_INPUTS.test(f)) ? [c] : [];
    if (c.name === "knip") return files.some((f) => KNIP_INPUTS.test(f)) ? [c] : [];
    return [c];
  });
};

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
  checks.push(affectedJest);
  checks.push({ name: "guards", command: ["bun", "run", "guards", "--quick"] });
  // knip (about 15 s) finds what a scoped lint cannot: an export, file, dependency or binary left unused or unlisted.
  if (lintable.length > 0 || files.some((f) => f === "package.json" || f === "knip.jsonc"))
    checks.push({ name: "knip", command: ["bun", "run", "knip"] });
  const factory = factoryTests(files);
  if (factory === "all") checks.push({ name: "factory", command: ["bun", "run", "factory:check"] });
  else if (factory.length > 0) checks.push({ name: "factory", command: [...FACTORY_TEST, ...factory] });
  return checks;
};

const FACTORY_TESTS = "factory/scripts";

type Source = { file: string; source: string };
const readSources = (dirs: string[], keep: (name: string) => boolean): Source[] =>
  dirs.flatMap((dir) =>
    (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
      .filter(keep)
      .map((f) => ({ file: `${dir}/${f}`, source: fs.readFileSync(path.join(dir, f), "utf8") })),
  );

/** Whether `source` imports the script `name` (any relative path) or runs it by file name. */
const reaches = (source: string, name: string) => {
  const escaped = name.replaceAll("-", "\\-");
  return new RegExp(`from ["'][./]*(?:[\\w-]+/)*${escaped}["']`).test(source) || new RegExp(`[/"'\`]${escaped}\\.ts`).test(source);
};

/**
 * The factory tests a check runs: "all" when the workflow file, an agent or factory.json changed (the scripted runtime
 * tests read them all); otherwise each changed test, and every test that imports or runs a changed script, directly or
 * through other scripts (`lib.ts` changed: so did every script that imports it). All 422 took about 110 s before.
 */
export const factoryTests = (
  files: string[],
  tests: () => Source[] = () => readSources([FACTORY_TESTS], (f) => f.endsWith(".test.ts")),
  scripts: () => Source[] = () => readSources([FACTORY_TESTS, "scripts"], (f) => f.endsWith(".ts") && !f.endsWith(".test.ts")),
): string[] | "all" => {
  if (files.some((f) => /^factory\/(workflows|agents)\//.test(f) || f === "factory/factory.json")) return "all";
  const changed = files.filter((f) => SCRIPT.test(f));
  if (changed.length === 0) return [];
  const all = tests();
  const picked = new Set(changed.filter((f) => f.endsWith(".test.ts") && all.some((t) => t.file === f)));
  // Grow the changed scripts by every script that imports or runs one of them, until nothing new joins.
  const names = new Set(changed.filter((f) => !f.endsWith(".test.ts")).map((f) => path.basename(f, ".ts")));
  if (names.size === 0) return [...picked].sort();
  const others = scripts();
  for (let grew = true; grew;) {
    grew = false;
    for (const s of others) {
      const name = path.basename(s.file, ".ts");
      if (!names.has(name) && [...names].some((n) => reaches(s.source, n))) {
        names.add(name);
        grew = true;
      }
    }
  }
  for (const t of all) if ([...names].some((n) => reaches(t.source, n))) picked.add(t.file);
  return [...picked].sort();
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
  const timings = results.map((r) => `${r.name} ${r.ms === 0 ? "cached" : `${(r.ms / 1000).toFixed(1)}s`}`).join(", ");
  const status = failed.length === 0 ? "check ok" : `check FAILED (${failed.map((r) => r.name).join(", ")})`;
  parts.push(`${status} in ${(totalMs / 1000).toFixed(1)}s (${timings})`);
  return { text: parts.join("\n\n"), ok: failed.length === 0 };
};

/**
 * The working tree's content as a tree hash (tracked and untracked files, through a scratch index so the real index
 * is untouched), or null when Git cannot say. Two full checks of the same tree get the same result.
 */
const treeKey = (): string | null => {
  const index = path.join(os.tmpdir(), `trainingtracker-check-index-${process.pid}`);
  const env = { ...(checkEnv() as NodeJS.ProcessEnv), GIT_INDEX_FILE: index };
  try {
    const git = (...args: string[]) => spawnSync("git", args, { env, encoding: "utf8" });
    if (git("read-tree", "HEAD").status !== 0 || git("add", "-A").status !== 0) return null;
    const tree = git("write-tree");
    return tree.status === 0 ? tree.stdout.trim() : null;
  } finally {
    fs.rmSync(index, { force: true });
  }
};

const CACHE_DIR = process.env.TT_CHECK_CACHE_DIR ?? path.join(os.tmpdir(), "trainingtracker-check-cache");
// gitleaks scans commits, not only the tree, so guards always runs.
const UNCACHED = new Set(["guards"]);
const CACHE_DAYS = 7;

/** Where a passed full check of this tree is recorded; the command is part of the key, so a changed check reruns. */
const cacheFile = (tree: string, check: Check): string =>
  path.join(CACHE_DIR, `${tree}-${check.name}-${createHash("sha256").update(check.command.join("\0")).digest("hex").slice(0, 12)}.ok`);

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
  const checks = quick ? quickChecks(changedFiles()) : fullChecksFor(touchedPaths());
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
