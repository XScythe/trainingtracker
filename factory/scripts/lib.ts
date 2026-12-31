import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type FactoryConfig = {
  project: string;
  repo: string;
  baseBranch: string;
  throttle: { dispatchEnabled: boolean; maxParallelImplementations: number; maxReviewRounds: number };
  prGuard: { maxDeletedFiles: number; maxDeletedShare: number; allowedAuthorEmails: string[] };
  autoMerge: { enabled: boolean; enableAfterCleanPrs: number; maxChangedLines: number; protectedPaths: string[] };
  // `lightModel` is legacy: only tt-review v4–7 and tt-rereview v3–6 read it.
  review: {
    lightMaxChangedLines: number;
    laterRounds: { instance: string; model: string };
    lightModel: string;
    /** Which PRs review-gate.ts gives to Astra in round 1; Sol is the reviewer's own model. */
    gate: {
      astra: { instance: string; model: string };
      dangerPaths: string[];
      solUpToLines: number;
      astraAboveLines: number;
      astraAtComplexity: number;
      reportAfterPrs: number;
    };
  };
  nightly: {
    scorerSampleRate: number;
    retroThresholds: { reviewRoundsPerPr: number; escalatedPrs: number; pausedRuns: number; mainCiFailures: number; dailyCostUsd?: number };
  };
  budget: { cacheBytes: number; warnAt: number };
};

export const factoryDir = join(import.meta.dir, "..");
/** Written by deploy.ts after T3 registers the workflow file: its git blob hash, time and versions. */
export const DEPLOYED_STAMP = join(homedir(), ".t3", "tt-deployed.json");
/**
 * One lock for everything that changes the root checkout or the T3 link: post-merge syncs, the nightly, deploy.ts.
 * Held with flock(1), so it is released when its holder dies.
 */
const RECONCILE_LOCK = process.env.TT_RECONCILE_LOCK_FILE ?? join(homedir(), ".t3", "tt-reconcile.lock");
const LOCK_HELD = "TT_RECONCILE_LOCK_HELD";
/** The environment for a process started under the lock that must take the lock itself (a detached deploy). */
export function envWithoutLock(): Record<string, string | undefined> {
  const { [LOCK_HELD]: _held, ...env } = process.env;
  return env;
}
/** Exit code when the lock could not be taken in time (EX_TEMPFAIL): the caller can run it again. */
export const LOCK_TIMEOUT_EXIT = 75;

/**
 * Re-runs this script under the reconcile lock, unless it already holds it, and exits with its code. `-o` keeps the
 * lock out of children, so a detached deploy started under the lock waits for it instead of inheriting it.
 */
export function holdReconcileLock(waitSeconds = Number(process.env.TT_RECONCILE_LOCK_WAIT ?? 900)): void {
  if (process.env[LOCK_HELD] === RECONCILE_LOCK) return;
  const result = Bun.spawnSync(
    ["flock", "-o", "-w", String(waitSeconds), "-E", String(LOCK_TIMEOUT_EXIT), RECONCILE_LOCK, process.execPath, ...process.argv.slice(1)],
    { stdout: "inherit", stderr: "inherit", env: { ...process.env, [LOCK_HELD]: RECONCILE_LOCK } },
  );
  if (result.exitCode === LOCK_TIMEOUT_EXIT) console.error(`could not take ${RECONCILE_LOCK} within ${waitSeconds}s: run it again`);
  process.exit(result.exitCode ?? 1);
}

// T3 rotates its trace log every few minutes, so read it newest file first.
const TRACES = ["server.trace.ndjson", "server.trace.ndjson.1"].map((name) => join(homedir(), ".t3", "userdata", "logs", name));

/** T3's newest "Workflows registered" report still in its trace log: when, and which name@version tags. */
export function lastRegistered(traces = TRACES): { atMs: number; workflows: string[] } | null {
  for (const trace of traces) {
    if (!existsSync(trace)) continue;
    const lines = readFileSync(trace, "utf8").split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (!line?.includes("Workflows registered")) continue;
      const span = JSON.parse(line) as { startTimeUnixNano: string; events: { name: string }[] };
      for (const event of span.events) {
        const match = /"workflows":\s*(\[[^\]]*\])/.exec(event.name);
        if (match) return { atMs: Number(BigInt(span.startTimeUnixNano) / 1_000_000n), workflows: JSON.parse(match[1]) as string[] };
      }
    }
  }
  return null;
}

export function readConfig(): FactoryConfig {
  return JSON.parse(readFileSync(join(factoryDir, "factory.json"), "utf8"));
}

export type CmdResult = { ok: boolean; out: string; err: string };
/** Runs `cmd` in `cwd`. A cwd that cannot be entered (missing, a file) is a failed command, never a thrown error. */
export function runIn(cwd: string, cmd: string[]): CmdResult {
  try {
    const result = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe" });
    return { ok: result.exitCode === 0, out: result.stdout.toString().trim(), err: result.stderr.toString().trim() };
  } catch (error) {
    return { ok: false, out: "", err: `cannot run ${cmd[0]} in ${cwd}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export function gh<T = unknown>(args: string[]): T {
  const result = Bun.spawnSync(["gh", ...args], { stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) {
    throw new Error(`gh ${args.join(" ")} failed: ${result.stderr.toString()}`);
  }
  const out = result.stdout.toString().trim();
  return (out === "" ? null : JSON.parse(out)) as T;
}

/** One changed file of a PR. A rename has both endpoints: a check that reads only `path` misses where the file came from. */
export type PrFile = {
  path: string;
  previousPath?: string;
  status: string;
  /** Added plus deleted lines, when GitHub gave them. */
  lines?: number;
};
/** A PR's changed files and whether the list is the whole diff (GitHub's files endpoint stops at 3000). */
export type PrFileList = { files: PrFile[]; complete: boolean; changedFiles: number };

/** Every path a PR touches: both endpoints of each rename, copy, add, change and delete. */
export const touchedPaths = (files: PrFile[]): string[] =>
  files.flatMap((file) => (file.previousPath && file.previousPath !== file.path ? [file.previousPath, file.path] : [file.path]));

/** Turns the pages of `GET /pulls/{n}/files` into a file list, complete only when it holds all `changedFiles` files. */
export function parsePrFiles(
  pages: { filename: string; previous_filename?: string; status: string; changes?: number }[][],
  changedFiles: number,
): PrFileList {
  const files = pages.flat().map((file) => ({
    path: file.filename,
    ...(file.previous_filename ? { previousPath: file.previous_filename } : {}),
    status: file.status,
    ...(file.changes === undefined ? {} : { lines: file.changes }),
  }));
  return { files, complete: files.length === changedFiles, changedFiles };
}

/** The whole file list of a PR from GitHub's REST API (`gh pr view --json files` stops at 100 files and drops rename sources). */
export function fetchPrFiles(repo: string, number: string | number): PrFileList {
  const { changed_files } = gh<{ changed_files: number }>(["api", `repos/${repo}/pulls/${number}`]);
  const pages = gh<{ filename: string; previous_filename?: string; status: string; changes: number }[][]>([
    "api",
    "--paginate",
    "--slurp",
    `repos/${repo}/pulls/${number}/files?per_page=100`,
  ]);
  return parsePrFiles(pages ?? [], changed_files);
}

export function print(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

export function isoDaysAgo(days: number, now = new Date()): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

/** Deterministic sample: the same PR on the same day always lands on the same side. */
export function sampled(key: string, rate: number): boolean {
  let hash = 2166136261;
  for (const char of key) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 0xffffffff < rate;
}

export const REVIEW_MARKER = "<!-- factory:review";
