import { readFileSync } from "node:fs";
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
  review: { lightMaxChangedLines: number; laterRounds: { instance: string; model: string }; lightModel: string };
  nightly: {
    scorerSampleRate: number;
    retroThresholds: { reviewRoundsPerPr: number; escalatedPrs: number; pausedRuns: number; mainCiFailures: number; dailyCostUsd?: number };
  };
  budget: { artifactBytes: number; cacheBytes: number; warnAt: number };
};

export const factoryDir = join(import.meta.dir, "..");
/** Written by deploy.ts after T3 registers the workflow file: its git blob hash, time and versions. */
export const DEPLOYED_STAMP = join(homedir(), ".t3", "tt-deployed.json");

export function readConfig(): FactoryConfig {
  return JSON.parse(readFileSync(join(factoryDir, "factory.json"), "utf8"));
}

export function gh<T = unknown>(args: string[]): T {
  const result = Bun.spawnSync(["gh", ...args], { stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) {
    throw new Error(`gh ${args.join(" ")} failed: ${result.stderr.toString()}`);
  }
  const out = result.stdout.toString().trim();
  return (out === "" ? null : JSON.parse(out)) as T;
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
