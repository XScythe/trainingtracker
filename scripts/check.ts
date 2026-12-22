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

const gitFields = (cwd: string, ...args: string[]): string[] | null => {
  const r = spawnSync("git", ["-c", "core.quotePath=false", ...args, "-z"], { cwd, encoding: "utf8" });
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
 * rename came from. Null when Git cannot say, so the caller runs everything rather than guesses.
 */
export const touchedPaths = (mergeBase: string | null, cwd = process.cwd()): string[] | null => {
  if (!mergeBase) return null;
  const diff = gitFields(cwd, "diff", "--name-status", "-M", mergeBase);
  const untracked = gitFields(cwd, "ls-files", "--others", "--exclude-standard");
  return diff && untracked ? [...new Set([...nameStatusPaths(diff), ...untracked])] : null;
};

// Files that never reach the Android bundle. CI skips the bundle step for a PR whose changes are all of these; anything
// else, no detected changes, or main builds it. A local check never does: it costs two minutes of every core, and in the
// 180 local checks that ran it in December 2026 it failed none.
const OUTSIDE_BUNDLE = /^(factory\/|docs\/|\.github\/|\.maestro\/|\.claude\/)|\.md$/;

export const bundleNeeded = (files: string[], env: Record<string, string | undefined> = process.env): boolean =>
  env.GITHUB_REF === "refs/heads/main" || files.length === 0 || !files.every((f) => OUTSIDE_BUNDLE.test(f));

// A local check runs the test files the branch reaches and that have not passed with the same inputs: scripts/reached-tests.ts
// and scripts/factory-tests.ts decide which. CI runs them all, with the coverage gates. `all`: what the branch changed is
// unknown, so every file counts as reached.
const localTests = (all: boolean): Check[] => {
  const flag = all ? ["--all"] : [];
  return [
    { name: "unit", command: ["bun", "run", "test:reached", "unit", ...flag] },
    { name: "jest", command: ["bun", "run", "test:reached", "screen", ...flag] },
    { name: "factory", command: ["bun", "run", "factory:changed", ...flag] },
  ];
};

// The inputs of the checks that look at one corner of the repo: a local full check whose changes miss them skips them.
const MIGRATION_INPUTS =
  /^drizzle\/|^src\/data\/schema\.ts$|^drizzle\.config\.ts$|^scripts\/(check-migrations|migration-[\w-]+)\.ts$|^(package\.json|bun\.lock)$/;
const EXPO_DEP_INPUTS = /^(package\.json|bun\.lock|app\.json|app\.config\.\w+)$/;
const KNIP_INPUTS = /\.(js|jsx|ts|tsx|mjs|cjs|mts)$|^(package\.json|knip\.jsonc)$/;

// `base` is what Bun's `--changed=<ref>` (a quick check's lint and format) compares with. Bun diffs against the ref itself, so
// `origin/main` would also pick up what main changed since the branch left it; main() passes the merge base (`mainBase`).

/**
 * A full check runs every check in CI. Locally (the pre-push hook on this shared host) each check runs only as far as
 * the branch's changes reach it: CI still runs all of it, with coverage, before anything merges. An unknown or empty
 * change set runs everything.
 */
export const fullChecksFor = (files: string[] | null, env: Record<string, string | undefined> = process.env): Check[] => {
  if (env.CI === "true") {
    const elsewhere = env.TT_CHECK_SKIP?.split(" ") ?? [];
    return fullChecks.filter((c) => !elsewhere.includes(c.name) && (c.name !== "bundle" || files === null || bundleNeeded(files, env)));
  }
  const all = files === null || files.length === 0;
  const tests = new Map(localTests(all).map((c) => [c.name, c]));
  const reached = (inputs: RegExp) => all || files.some((f) => inputs.test(f));
  return fullChecks.flatMap((c): Check[] => {
    if (c.name === "bundle") return [];
    if (c.name === "migrations") return reached(MIGRATION_INPUTS) ? [c] : [];
    if (c.name === "expo-deps") return reached(EXPO_DEP_INPUTS) ? [c] : [];
    if (c.name === "knip") return reached(KNIP_INPUTS) ? [c] : [];
    return [tests.get(c.name) ?? c];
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
  // Formats the changed files rather than failing on them, as the commit hook does.
  checks.push({ name: "format", command: files ? ["bun", "run", "format", `--changed=${base}`] : ["bun", "run", "format:check"] });
  checks.push({ name: "guards", command: ["bun", "run", "guards", "--quick"] });
  // knip (about 15 s) finds what a scoped lint cannot: an export, file, dependency or binary left unused or unlisted.
  if (files === null || lintable.length > 0 || files.some((f) => f === "package.json" || f === "knip.jsonc"))
    checks.push({ name: "knip", command: ["bun", "run", "knip"] });
  return [...checks, ...localTests(files === null)];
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

const report = (results: CheckResult[], totalMs: number, notRun: Check[] = []): { text: string; ok: boolean } => {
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
  if (notRun.length > 0) parts.push(`Not run until those pass: ${notRun.map((c) => c.name).join(", ")}`);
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
// hold (the index, origin/main). Each kind of test keeps a cache of its own, by file.
const TESTS = new Set(["unit", "jest", "factory"]);
const UNCACHED = new Set(["guards", ...TESTS]);
const CACHE_DAYS = 7;

/** Where a passed check of this tree is recorded; the command is part of the key, so a changed check reruns. */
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
 * A local check skips each step that already passed on this exact tree: a push after a quick check reruns only what that
 * one ran in part, and a second push of the same commit next to nothing. TT_CHECK_NO_CACHE=1 runs all.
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

/**
 * How many heavy steps run at once on this machine, over every check of every worktree: each of the three test suites, and
 * the cheap checks of one run together, is a step of two to four processes, and the host has six cores. Agents working in
 * parallel share these places step by step, so none waits for another's whole check, and a run whose steps all passed
 * before waits for nothing.
 */
const PLACES = 3;
const BUSY = 75;

const tryPlace = (file: string): Promise<(() => void) | null> =>
  new Promise((resolve) => {
    // The lock lives as long as `cat`, which ends when `release` closes its input or this process goes away.
    const holder = spawn("flock", ["-n", "-E", String(BUSY), file, "sh", "-c", "echo held; exec cat"], {
      stdio: ["pipe", "pipe", "ignore"],
    });
    holder.stdout.once("data", () => resolve(() => holder.stdin.end()));
    holder.on("close", () => resolve(null));
  });

let toldToWait = false;
/** Waits for one of the machine's places, runs `step` in it and gives it back. In CI, or without flock, runs it at once. */
export const inPlace = async <T>(
  step: () => Promise<T>,
  env: Record<string, string | undefined> = process.env,
  { places = PLACES, dir = os.tmpdir() } = {},
): Promise<T> => {
  if (env.CI || env.TT_CHECK_LOCKED || spawnSync("flock", ["--version"]).status !== 0) return step();
  for (;;) {
    for (let place = 1; place <= places; place++) {
      const release = await tryPlace(path.join(dir, `trainingtracker-check-place-${place}.lock`));
      if (!release) continue;
      try {
        return await step();
      } finally {
        release();
      }
    }
    if (!toldToWait) console.log("check: other checks are using this machine; waiting for a place");
    toldToWait = true;
    await new Promise((resolve) => setTimeout(resolve, 1000 + Math.random() * 1000));
  }
};

/**
 * In CI every check runs at once. Locally the cheap ones run first, and the tests only once those pass: most failed checks
 * fail on lint, format, types or knip, and fixing that changes the files the tests ran on.
 */
const runLocal = async (checks: Check[]): Promise<{ results: CheckResult[]; notRun: Check[] }> => {
  const tree = process.env.TT_CHECK_NO_CACHE ? null : treeKey();
  const cheap = checks.filter((c) => !TESTS.has(c.name));
  const tests = checks.filter((c) => TESTS.has(c.name));
  const results = await inPlace(() => runCached(cheap, tree));
  if (results.some((r) => r.code !== 0)) return { results, notRun: tests };
  return { results: [...results, ...(await Promise.all(tests.map((c) => inPlace(() => runCheck(c)))))], notRun: [] };
};

const main = async (quick: boolean) => {
  const base = mainBase();
  const start = Date.now();
  if (process.env.CI) {
    const results = await Promise.all(
      (quick ? quickChecks(changedFiles(base), base ?? undefined) : fullChecksFor(touchedPaths(base))).map(runCheck),
    );
    const { text, ok } = report(results, Date.now() - start);
    (ok ? console.log : console.error)(text);
    return ok ? 0 : 1;
  }
  const checks = quick ? quickChecks(changedFiles(base), base ?? undefined) : fullChecksFor(touchedPaths(base));
  // Formatting writes the files the other steps read, so a quick check does it before them.
  const format = quick ? checks.filter((c) => c.name === "format") : [];
  const formatted = await Promise.all(format.map(runCheck));
  const { results, notRun } = await runLocal(checks.filter((c) => !format.includes(c)));
  const { text, ok } = report([...formatted, ...results], Date.now() - start, notRun);
  (ok ? console.log : console.error)(text);
  return ok ? 0 : 1;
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
  process.exit(await main(process.argv.includes("--quick")));
}
