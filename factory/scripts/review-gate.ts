// Chooses the model of review round 1: Sol (the reviewer's own, in its agent.md) or Astra (`review.gate.astra`), which
// costs four times as much a token. Rules decide the clear cases; the workflow asks the `review-rater` agent the rest.
// Usage: bun factory/scripts/review-gate.ts <pr-number>                     → {"choice":"astra"|"sol"|"rate","by":…,"reason":…}
//        bun factory/scripts/review-gate.ts <pr-number> --record <json>     settles `{gate, rating}` (rating null: the rater
//        failed), posts the choice on the PR for gate-report.ts, and prints {"choice":"astra"|"sol","by":…,"reason":…}
import { fetchPrFiles, gh, type PrFileList, print, readConfig, touchedPaths } from "./lib";

export type GateRules = { dangerPaths: string[]; solUpToLines: number; astraAboveLines: number; astraAtComplexity: number };
export type Gate = { choice: "astra" | "sol" | "rate"; by: "label" | "incomplete" | "danger" | "size" | "rater"; reason: string };
/** What the `review-rater` agent submits. */
export type Rating = {
  impact: "small" | "medium" | "large";
  rollback: "low" | "medium" | "high";
  timing: boolean;
  restart: boolean;
  agreement: boolean;
  calculations: boolean;
  reason: string;
};

/** Files whose lines say nothing about how hard the change is to review: tests, docs, and what tools write. */
const NOT_PRODUCT =
  /\.test\.tsx?$|^tests\/|^\.maestro\/|(^|\/)fixtures\/|\.md$|^docs\/|^drizzle\/meta\/|(^|\/)bun\.lock$|\.(json|snap|png|jpe?g|webp|svg|ttf)$/;

const labelled = (labels: readonly string[]) =>
  labels.includes("review:astra") ? ("astra" as const) : labels.includes("review:sol") ? ("sol" as const) : null;

/** First match wins: a label (the PR's before its ticket's), a dangerous file, then size. */
export function gateByRules(pr: { labels: string[]; ticketLabels: string[]; list: PrFileList }, rules: GateRules): Gate {
  for (const [labels, whose] of [
    [pr.labels, "the PR"],
    [pr.ticketLabels, "its ticket"],
  ] as const) {
    const choice = labelled(labels);
    if (choice) return { choice, by: "label", reason: `${whose} has the label review:${choice}` };
  }
  const { files, complete, changedFiles } = pr.list;
  // A truncated list could hide any file.
  if (!complete) return { choice: "astra", by: "incomplete", reason: `file list incomplete (${files.length} of ${changedFiles} files)` };
  const danger = touchedPaths(files).find((path) => rules.dangerPaths.some((prefix) => path.startsWith(prefix)));
  if (danger) return { choice: "astra", by: "danger", reason: `touches stored data (${danger})` };
  const lines = files.filter((file) => !NOT_PRODUCT.test(file.path)).reduce((sum, file) => sum + (file.lines ?? 0), 0);
  const size = `${lines} changed lines of product code`;
  if (lines > rules.astraAboveLines) return { choice: "astra", by: "size", reason: `${size}, more than ${rules.astraAboveLines}` };
  if (lines <= rules.solUpToLines) return { choice: "sol", by: "size", reason: `${size}, at most ${rules.solUpToLines}` };
  return { choice: "rate", by: "rater", reason: size };
}

/** What a rating makes of a PR the rules left open. No rating means nobody could say it is safe, so it gets Astra. */
export function gateByRating(rating: Rating | null, rules: GateRules): Gate {
  if (!rating) return { choice: "astra", by: "rater", reason: "the rater gave no answer" };
  const complex = (["timing", "restart", "agreement", "calculations"] as const).filter((question) => rating[question]);
  const why = [
    ...(rating.impact === "large" ? ["large impact"] : []),
    ...(rating.rollback === "high" ? ["high rollback cost"] : []),
    ...(complex.length >= rules.astraAtComplexity ? [`complex (${complex.join(", ")})`] : []),
  ];
  const found = `impact ${rating.impact}, rollback cost ${rating.rollback}, complexity ${complex.join(", ") || "none"}`;
  return { choice: why.length > 0 ? "astra" : "sol", by: "rater", reason: `${why.join(", ") || found}. ${rating.reason.trim()}` };
}

/** Starts the comment that records a choice. Not `factory:review…`, which metrics.ts counts as a review round. */
export const GATE_MARKER = "<!-- factory:gate ";
export const gateComment = (gate: Gate) =>
  `${GATE_MARKER}choice=${gate.choice} by=${gate.by} -->\nReview round 1 runs on **${gate.choice === "astra" ? "Astra" : "Sol"}**: ${gate.reason}`;

type Labels = { labels: { name: string }[] };
const names = (from: Labels) => from.labels.map((label) => label.name);

if (import.meta.main) {
  const [number, flag, input] = process.argv.slice(2);
  if (!number) throw new Error("usage: review-gate.ts <pr-number> [--record <json>]");
  const { repo, review } = readConfig();
  if (flag === "--record") {
    const { gate, rating } = JSON.parse(input ?? "") as { gate: Gate; rating: Rating | null };
    const settled = gate.choice === "rate" ? gateByRating(rating, review.gate) : gate;
    gh(["api", `repos/${repo}/issues/${number}/comments`, "-f", `body=${gateComment(settled)}`]);
    print(settled);
  } else {
    const pr = gh<Labels & { closingIssuesReferences: { number: number }[] }>([
      "pr",
      "view",
      number,
      "--repo",
      repo,
      "--json",
      "labels,closingIssuesReferences",
    ]);
    const ticketLabels = pr.closingIssuesReferences.flatMap((issue) =>
      names(gh<Labels>(["issue", "view", String(issue.number), "--repo", repo, "--json", "labels"])),
    );
    print(gateByRules({ labels: names(pr), ticketLabels, list: fetchPrFiles(repo, number) }, review.gate));
  }
}
