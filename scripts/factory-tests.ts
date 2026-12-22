// Runs factory test files for a local check: each in its own `bun test`, a few at once (slowest first, by the times
// recorded last run). By default the files the branch's changes reach, skipping each that already passed with the same
// inputs, on any branch or worktree of this machine; what a file's inputs are, and the copy of the repository it runs
// in, are scripts/factory-inputs.ts's. Then the workflow file's own check (check-workflows.ts) runs.
// CI runs `bun run factory:check` (every file, four at a time, uncached) instead.
// Usage: bun scripts/factory-tests.ts [--all | <test file>...]   TT_CHECK_NO_CACHE=1 skips none.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkEnv } from "./check";
import { baseListing, copyState, declaredInputs, git, inputsOf, type Listing, passKey, TABLE, workingListing } from "./factory-inputs";

// Tests that start processes run past bun's 5 s default on a loaded host; `factory:check` passes the same timeout.
const FACTORY_TEST_ARGS = ["test", "--timeout", "60000"];

const FACTORY_TESTS = "factory/scripts";
const WORKERS = Math.max(1, Number(process.env.TT_FACTORY_WORKERS || 3) || 3);
const OUTPUT_CAP_LINES = 60;

const cacheDir = (env: Record<string, string | undefined> = process.env) =>
  env.TT_CHECK_CACHE_DIR ?? path.join(os.tmpdir(), "trainingtracker-check-cache");
const passFile = (dir: string, key: string) => path.join(dir, `factory-${key}.ok`);
const timingsFile = (dir: string) => path.join(dir, "factory-timings.json");

/** A test to run: in a copy of the repository when its inputs are listed, and recorded under `key` when it passes. */
type Planned = { file: string; copy?: { isInput: (file: string) => boolean; names: boolean }; key?: string };
type Run = Planned & { code: number; output: string; ms: number };

/** The mode Git gives a submodule, which the working tree holds as a folder. */
const SUBMODULE = "160000";

type Source = { root: string; listing: Listing; env: NodeJS.ProcessEnv };

/**
 * A repository in `dir` holding `test`'s copy of the working tree: its inputs from the listed blobs, the other names as
 * empty files when it asks for them, and the same files tracked as in the real one. Only paths the working tree has are
 * written; one that is tracked and missing may lie behind a file or a link the copy holds, so it goes into the copy's
 * index alone.
 */
const buildCopy = ({ root, listing, env: snapshot }: Source, { isInput, names }: NonNullable<Planned["copy"]>, dir: string) => {
  const held = [...listing].filter(([file]) => names || isInput(file));
  const present = held.filter(([, { blob }]) => blob);
  const inputs = present.filter(([file]) => isInput(file)).map(([file]) => file);
  git(root, ["checkout-index", "-z", "--stdin", `--prefix=${dir}/`], snapshot, `${inputs.join("\0")}\0`);
  for (const [file, { mode }] of present) {
    if (isInput(file)) continue;
    fs.mkdirSync(path.join(dir, mode === SUBMODULE ? file : path.dirname(file)), { recursive: true });
    if (mode !== SUBMODULE) fs.writeFileSync(path.join(dir, file), "");
  }
  const env: NodeJS.ProcessEnv = { ...checkEnv(), GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1" };
  git(dir, ["init", "-q", "--template=", "-b", "main"], env);
  if (fs.existsSync(path.join(root, "node_modules"))) {
    fs.symlinkSync(path.resolve(root, "node_modules"), path.join(dir, "node_modules"));
    // .gitignore's `node_modules/` does not match a link.
    fs.mkdirSync(path.join(dir, ".git/info"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".git/info/exclude"), "node_modules\n");
  }
  const tracked = held.filter(([, entry]) => entry.tracked);
  const added = tracked.filter(([, { blob, mode }]) => blob && mode !== SUBMODULE).map(([file]) => file);
  if (added.length > 0)
    git(dir, ["--literal-pathspecs", "add", "-f", "--pathspec-from-file=-", "--pathspec-file-nul"], env, `${added.join("\0")}\0`);
  // What Git cannot add from the copy's files is written straight into its index: a missing path, and a submodule.
  const empty = git(dir, ["hash-object", "-w", "--stdin"], env, "").trim();
  const listed = tracked
    .filter(([, { blob, mode }]) => !blob || mode === SUBMODULE)
    .map(([file, { blob, mode }]) => `${blob ? `${mode} ${blob}` : `100644 ${empty}`}\t${file}\0`);
  git(dir, ["update-index", "-z", "--index-info"], env, listed.join(""));
  git(
    dir,
    ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "--no-gpg-sign", "-m", "copy"],
    env,
  );
};

/** Runs one file in `cwd`, with `temp` as its temporary folder: what the test leaves there goes when the caller removes it. */
const bunTest = (file: string, cwd: string, temp: string): Promise<{ code: number; output: string }> =>
  new Promise((resolve) => {
    let output = "";
    const env = checkEnv({ ...process.env, TMPDIR: temp });
    const child = spawn(process.execPath, [...FACTORY_TEST_ARGS, `./${file}`], { cwd, env });
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (e) => resolve({ code: 127, output: String(e) }));
    child.on("close", (code) => resolve({ code: code ?? 1, output }));
  });

const MEMORY = "/dev/shm";
/**
 * Where the tests' scratch repositories go: in memory where there is room, as Git waits for the disk on most writes (a
 * quarter of the Git-heavy tests' CPU time on the factory's host). A folder the caller chose with TMPDIR is kept.
 */
const scratchRoot = () => {
  try {
    const { bavail, bsize } = fs.statfsSync(MEMORY);
    fs.accessSync(MEMORY, fs.constants.W_OK);
    if (!process.env.TMPDIR && os.freemem() > ROOM && bavail * bsize > ROOM) return MEMORY;
  } catch {
    // No memory file system here.
  }
  return fs.realpathSync(os.tmpdir());
};
const ROOM = 2 ** 30;

const runTest = async (planned: Planned, source: Source | null): Promise<Run> => {
  const start = Date.now();
  const scratch = fs.mkdtempSync(path.join(scratchRoot(), "tt-factory-"));
  const temp = path.join(scratch, "tmp");
  fs.mkdirSync(temp);
  try {
    if (!planned.copy || !source) return { ...planned, ...(await bunTest(planned.file, process.cwd(), temp)), ms: Date.now() - start };
    const dir = path.join(scratch, "repo");
    fs.mkdirSync(dir);
    buildCopy(source, planned.copy, dir);
    const run = await bunTest(planned.file, dir, temp);
    const hint = `(ran in a copy of the repository holding only its inputs in ${TABLE}: a file it cannot find belongs there)`;
    return { ...planned, code: run.code, output: run.code === 0 ? run.output : `${run.output}\n${hint}`, ms: Date.now() - start };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
};

/** Runs `items` `workers` at a time, in the order given. */
const pool = async <I, T>(items: I[], workers: number, run: (item: I) => Promise<T>): Promise<T[]> => {
  const results: T[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(workers, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++] as I;
        results.push(await run(item));
      }
    }),
  );
  return results;
};

const capOutput = (output: string) => {
  const lines = output.trimEnd().split("\n");
  return lines.length <= OUTPUT_CAP_LINES
    ? lines.join("\n")
    : [...lines.slice(-OUTPUT_CAP_LINES), `(the first ${lines.length - OUTPUT_CAP_LINES} lines hidden)`].join("\n");
};

const readJson = <T>(file: string, fallback: T): T => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
};

/** The files asked for, each with how it runs; those the branch reaches when none is named. */
const plan = (args: string[], tests: string[], source: Source | null): Planned[] => {
  const table = declaredInputs(".");
  const base = source && args.length === 0 ? baseListing(source.root) : null;
  const wanted = args.length === 0 || args.includes("--all") ? tests : tests.filter((t) => args.includes(t));
  return wanted.flatMap((file): Planned[] => {
    const declared = table[file];
    if (!source || !declared || declared.live) return [{ file }];
    const names = declared.names ?? false;
    const isInput = inputsOf(file, declared, source.listing, source.root);
    const state = copyState(source.listing, isInput, names);
    if (base && copyState(base, isInput, names) === state) return [];
    return [{ file, copy: { isInput, names }, key: passKey(file, state) }];
  });
};

const main = async (args: string[]): Promise<number> => {
  const tests = fs
    .readdirSync(FACTORY_TESTS)
    .filter((f) => f.endsWith(".test.ts"))
    .map((f) => `${FACTORY_TESTS}/${f}`)
    .sort();
  const unknown = args.filter((a) => a !== "--all" && !tests.includes(a));
  if (unknown.length > 0) {
    console.error(`factory-tests: not a factory test: ${unknown.join(", ")}`);
    return 2;
  }
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "tt-factory-snapshot-"));
  try {
    let source: Source | null = null;
    try {
      source = { root: process.cwd(), ...workingListing(process.cwd(), scratch) };
    } catch (e) {
      console.error(`factory-tests: running every file in the checkout, Git cannot list it: ${String(e)}`);
    }
    const wanted = plan(source ? args : ["--all"], tests, source);
    const dir = cacheDir();
    const cached = !process.env.CI && !process.env.TT_CHECK_NO_CACHE;
    const passed = wanted.filter((t) => cached && t.key && fs.existsSync(passFile(dir, t.key)));
    const timings = readJson<Record<string, number>>(timingsFile(dir), {});
    const time = (t: Planned) => timings[t.file] ?? Number.MAX_SAFE_INTEGER;
    const todo = wanted.filter((t) => !passed.includes(t)).sort((a, b) => time(b) - time(a) || a.file.localeCompare(b.file));

    const runs = await pool(todo, WORKERS, (t) => runTest(t, source));
    const workflows = spawnSync(process.execPath, ["factory/scripts/check-workflows.ts"], { encoding: "utf8" });
    const failed = runs.filter((r) => r.code !== 0);

    fs.mkdirSync(dir, { recursive: true });
    for (const r of runs) {
      timings[r.file] = r.ms;
      if (cached && r.code === 0 && r.key) fs.writeFileSync(passFile(dir, r.key), "");
    }
    fs.writeFileSync(timingsFile(dir), JSON.stringify(timings));
    for (const r of failed) console.error(`✗ ${r.file} failed (exit ${r.code})\n${capOutput(r.output)}\n`);
    if (workflows.status !== 0) console.error(`✗ check-workflows failed\n${workflows.stdout}${workflows.stderr}`);
    const secs = (ms: number) => `${(ms / 1000).toFixed(0)}s`;
    const slowest = [...runs].sort((a, b) => b.ms - a.ms)[0];
    console.log(
      `summary: factory tests: ${wanted.length} of ${tests.length} files reached, ${passed.length} passed before with the same inputs, ${runs.length} ran${slowest ? ` (slowest ${path.basename(slowest.file)} ${secs(slowest.ms)})` : ""}`,
    );
    return failed.length > 0 || workflows.status !== 0 ? 1 : 0;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
};

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
