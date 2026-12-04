// Free first stage of the nightly retro gate: counts failure signals over the last day, no LLM.
// Usage: bun factory/scripts/metrics.ts <paused-run-count>
import { REVIEW_MARKER, gh, isoDaysAgo, print, readConfig, sampled } from "./lib";
import { factorySpend, readSessions } from "./spend";

type Pr = {
  number: number;
  url: string;
  labels: { name: string }[];
  comments: { body: string }[];
};

const pausedRuns = Number(process.argv[2] ?? 0);
const { repo, baseBranch, nightly } = readConfig();
const since = isoDaysAgo(1);
const day = since.slice(0, 10);

const touched = gh<Pr[]>([
  "pr",
  "list",
  "--repo",
  repo,
  "--state",
  "all",
  "--search",
  `updated:>=${day}`,
  "--limit",
  "100",
  "--json",
  "number,url,labels,comments",
]);
const merged = gh<{ url: string }[]>([
  "pr",
  "list",
  "--repo",
  repo,
  "--state",
  "merged",
  "--search",
  `merged:>=${day}`,
  "--limit",
  "100",
  "--json",
  "url",
]);
const mainCiFailures = gh<unknown[]>([
  "run",
  "list",
  "--repo",
  repo,
  "--branch",
  baseBranch,
  "--status",
  "failure",
  "--created",
  `>=${day}`,
  "--limit",
  "100",
  "--json",
  "databaseId",
]).length;

const reviewRounds = touched.map((pr) => ({
  url: pr.url,
  rounds: pr.comments.filter((comment) => comment.body.startsWith(REVIEW_MARKER)).length,
}));
const manyRounds = reviewRounds.filter((pr) => pr.rounds >= nightly.retroThresholds.reviewRoundsPerPr);
const escalated = touched.filter((pr) => pr.labels.some((label) => label.name === "ready-for-human"));

const spend = factorySpend(readSessions(), Date.parse(since));
const costPerMergedPr = merged.length > 0 ? Math.round((spend.totalUsd / merged.length) * 100) / 100 : null;

const t = nightly.retroThresholds;
const signals = [
  ...(manyRounds.length > 0 ? [{ kind: "review-rounds", prs: manyRounds.map((pr) => pr.url) }] : []),
  ...(escalated.length >= t.escalatedPrs ? [{ kind: "escalated", prs: escalated.map((pr) => pr.url) }] : []),
  ...(pausedRuns >= t.pausedRuns ? [{ kind: "paused-runs", count: pausedRuns }] : []),
  ...(mainCiFailures >= t.mainCiFailures ? [{ kind: "main-ci-failures", count: mainCiFailures }] : []),
  ...(t.dailyCostUsd !== undefined && spend.totalUsd >= t.dailyCostUsd
    ? [{ kind: "daily-cost", usd: spend.totalUsd, byStep: spend.byStep }]
    : []),
];

print({
  since,
  trip: signals.length > 0,
  signals,
  sample: merged.map((pr) => pr.url).filter((url) => sampled(`${url}@${day}`, nightly.scorerSampleRate)),
  mergedCount: merged.length,
  spend,
  costPerMergedPr,
});
