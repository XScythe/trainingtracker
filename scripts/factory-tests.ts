// Runs factory test files for a local check: each in its own `bun test`, a few at once (slowest first, by the times
// recorded last run), skipping each file that already passed with every input it reads unchanged. What a file reads is
// scripts/factory-inputs.ts's analysis; a pass is recorded under the content of those files, the npm packages it uses at
// their bun.lock versions, and Bun's version, in the machine-wide check cache, so another branch or worktree whose
// inputs match skips it too. Then the workflow file's own check (check-workflows.ts) runs.
// CI runs `bun run factory:check` (every file, in one process, uncached) instead.
// Usage: bun scripts/factory-tests.ts --all | <test file>...   TT_CHECK_NO_CACHE=1 runs every file it is given.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  analyseFactoryTests,
  declaredDependencies,
  type FactoryTest,
  factoryTestSources,
  keyFiles,
  lockedVersions,
  repoIndex,
  scriptSources,
} from "./factory-inputs";

/** Part of every key: a change to how keys are made, or to what a pass means, starts over. */
const KEY_VERSION = "1";
const WORKERS = Math.max(1, Number(process.env.TT_FACTORY_WORKERS ?? 3) || 3);
const OUTPUT_CAP_LINES = 60;

const cacheDir = (env: Record<string, string | undefined> = process.env) =>
  env.TT_CHECK_CACHE_DIR ?? path.join(os.tmpdir(), "trainingtracker-check-cache");

/**
 * Every file in the working tree (tracked and untracked, not ignored) with its blob id, through a scratch index so the
 * real one is untouched; null when Git cannot say.
 */
const workingBlobs = (cwd = process.cwd()): Map<string, string> | null => {
  const index = path.join(os.tmpdir(), `trainingtracker-factory-index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    const git = (...args: string[]) => spawnSync("git", args, { cwd, env, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    if (git("read-tree", "HEAD").status !== 0 || git("add", "-A").status !== 0) return null;
    const listed = git("ls-files", "-s", "-z");
    if (listed.status !== 0) return null;
    const blobs = new Map<string, string>();
    for (const entry of listed.stdout.split("\0")) {
      const match = /^\d+ ([0-9a-f]+) \d+\t(.+)$/s.exec(entry);
      if (match?.[1] && match[2]) blobs.set(match[2], match[1]);
    }
    return blobs;
  } finally {
    fs.rmSync(index, { force: true });
  }
};

/** The key a pass of `test` is recorded under: the content of its key files, its packages' versions, Bun's version. */
const testKey = (
  test: FactoryTest,
  blobs: Map<string, string>,
  versions: Map<string, string>,
  bun = process.versions.bun ?? "",
): string => {
  const hash = createHash("sha256").update(`${KEY_VERSION}\0${bun}\0${test.file}\0`);
  for (const file of keyFiles(test, [...blobs.keys()])) hash.update(`${file}\0${blobs.get(file)}\0`);
  for (const name of test.inputs.packages) hash.update(`npm:${name}@${versions.get(name) ?? "?"}\0`);
  return hash.digest("hex").slice(0, 40);
};

const passFile = (dir: string, key: string) => path.join(dir, `factory-${key}.ok`);
const timingsFile = (dir: string) => path.join(dir, "factory-timings.json");

type Run = { file: string; code: number; output: string; ms: number };

const runFile = (file: string): Promise<Run> =>
  new Promise((resolve) => {
    const start = Date.now();
    let output = "";
    const child = spawn(process.execPath, ["test", file], { env: process.env });
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (e) => resolve({ file, code: 127, output: String(e), ms: Date.now() - start }));
    child.on("close", (code) => resolve({ file, code: code ?? 1, output, ms: Date.now() - start }));
  });

/** Runs `files` `workers` at a time, in the order given. */
export const pool = async <T>(items: string[], workers: number, run: (item: string) => Promise<T>): Promise<T[]> => {
  const results: T[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(workers, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++] as string;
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

if (import.meta.main) {
  const args = process.argv.slice(2);
  const tests = analyseFactoryTests(
    factoryTestSources(),
    scriptSources(),
    repoIndex(spawnSync("git", ["ls-files"], { encoding: "utf8" }).stdout.split("\n").filter(Boolean)),
    declaredDependencies(fs.readFileSync("package.json", "utf8")),
  );
  const wanted = args.includes("--all") ? tests : tests.filter((t) => args.includes(t.file));
  const unknown = args.filter((a) => a !== "--all" && !tests.some((t) => t.file === a));
  if (unknown.length > 0) {
    console.error(`factory-tests: not a factory test: ${unknown.join(", ")}`);
    process.exit(2);
  }
  const dir = cacheDir();
  const cached = !process.env.CI && !process.env.TT_CHECK_NO_CACHE;
  const blobs = cached ? workingBlobs() : null;
  const versions = lockedVersions(fs.existsSync("bun.lock") ? fs.readFileSync("bun.lock", "utf8") : "");
  const keys = new Map(blobs ? wanted.map((t) => [t.file, testKey(t, blobs, versions)]) : []);
  const passed = wanted.filter((t) => keys.has(t.file) && fs.existsSync(passFile(dir, keys.get(t.file) as string)));
  const timings = readJson<Record<string, number>>(timingsFile(dir), {});
  const todo = wanted
    .filter((t) => !passed.includes(t))
    .map((t) => t.file)
    .sort((a, b) => (timings[b] ?? Number.MAX_SAFE_INTEGER) - (timings[a] ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b));

  const runs = await pool(todo, WORKERS, runFile);
  const workflows = spawnSync(process.execPath, ["factory/scripts/check-workflows.ts"], { encoding: "utf8" });
  const failed = runs.filter((r) => r.code !== 0);

  if (blobs) {
    fs.mkdirSync(dir, { recursive: true });
    for (const r of runs) {
      timings[r.file] = r.ms;
      const key = keys.get(r.file);
      if (r.code === 0 && key) fs.writeFileSync(passFile(dir, key), "");
    }
    fs.writeFileSync(timingsFile(dir), JSON.stringify(timings));
  }
  for (const r of failed) console.error(`✗ ${r.file} failed (exit ${r.code})\n${capOutput(r.output)}\n`);
  if (workflows.status !== 0) console.error(`✗ check-workflows failed\n${workflows.stdout}${workflows.stderr}`);
  const secs = (ms: number) => `${(ms / 1000).toFixed(0)}s`;
  const slowest = [...runs].sort((a, b) => b.ms - a.ms)[0];
  console.log(
    `summary: factory tests: ${wanted.length} of ${tests.length} files reached, ${passed.length} passed before with the same inputs, ${runs.length} ran${slowest ? ` (slowest ${path.basename(slowest.file)} ${secs(slowest.ms)})` : ""}`,
  );
  process.exit(failed.length > 0 || workflows.status !== 0 ? 1 : 0);
}
