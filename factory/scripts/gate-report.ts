// Once `review.gate.reportAfterPrs` PRs went through the reviewer gate, files one issue that sets Astra's round 1 beside
// Sol's: blocking findings, disputes and cost. The owner then judges whether the thresholds in factory.json fit.
// Usage: bun factory/scripts/gate-report.ts   Prints {"prs": <gated and reviewed>, "issue": <url or null>}.
import { gh, print, readConfig, REVIEW_MARKER } from "./lib";
import { GATE_MARKER, type Gate } from "./review-gate";
import { readSessions, type Session } from "./spend";

const TITLE = "Reviewer gate: how Astra and Sol did in round 1";

export type Comment = { pr: number; at: number; body: string };
type Review = {
  pr: number;
  choice: "astra" | "sol";
  by: Gate["by"];
  blocking: number;
  disputed: boolean;
  /** When the model was chosen and when its review was posted: the review's OpenCode sessions started in between. */
  from: number;
  to: number;
};

/** Each gate choice with the round 1 review that followed it. A choice whose review has not been posted is left out. */
export function gatedReviews(comments: readonly Comment[]): Review[] {
  const reviews: Review[] = [];
  for (const [pr, own] of Map.groupBy(comments, (comment) => comment.pr)) {
    const ordered = own.toSorted((a, b) => a.at - b.at);
    const gates = ordered.flatMap((comment, index) => (comment.body.startsWith(GATE_MARKER) ? [index] : []));
    for (const [nth, start] of gates.entries()) {
      const gate = ordered[start];
      const [, choice, by] = /choice=(astra|sol) by=(\w+)/.exec(gate?.body ?? "") ?? [];
      const after = ordered.slice(start + 1, gates[nth + 1]);
      const review = after.find((comment) => comment.body.startsWith(`${REVIEW_MARKER} round=1 `));
      if (!gate || !choice || !review) continue;
      reviews.push({
        pr,
        choice: choice as Review["choice"],
        by: by as Gate["by"],
        blocking: review.body.match(/\*\*Blocking/g)?.length ?? 0,
        disputed: after.some((comment) => comment.body.startsWith("<!-- factory:dispute round=1 ")),
        from: gate.at,
        to: review.at,
      });
    }
  }
  return reviews;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const startedIn = (session: Session, review: Review) => {
  const at = session.time?.created ?? 0;
  return at >= review.from && at <= review.to;
};

/**
 * The issue's text. A session names no PR, so it counts when its model matches a gated review it started within. A review
 * that took several sessions costs their sum.
 */
export function gateReport(reviews: readonly Review[], sessions: readonly Session[]): string {
  const row = (choice: Review["choice"]) => {
    const own = reviews.filter((review) => review.choice === choice);
    const costs = sessions
      .filter((session) => /^tt-(re)?review: review-1(@|$)/.test(session.title ?? "") && session.model?.id?.includes(choice))
      .filter((session) => own.some((review) => startedIn(session, review)))
      .map((session) => session.cost ?? 0);
    const findings = own.length === 0 ? "–" : (sum(own.map((review) => review.blocking)) / own.length).toFixed(1);
    const cost = own.length === 0 || sum(costs) === 0 ? "–" : `$${(sum(costs) / own.length).toFixed(2)}`;
    return `| ${choice === "astra" ? "Astra" : "Sol"} | ${own.length} | ${findings} | ${own.filter((r) => r.disputed).length} | ${cost} |`;
  };
  const by = (choice: Review["choice"]) =>
    [...Map.groupBy(reviews, (review) => review.by)]
      .map(([why, own]) => [why, own.filter((review) => review.choice === choice).length] as const)
      .filter(([, count]) => count > 0)
      .map(([why, count]) => `${why} ${count}`)
      .join(", ") || "none";
  return [
    `${new Set(reviews.map((review) => review.pr)).size} PRs went through the reviewer gate (\`factory/scripts/review-gate.ts\`).`,
    "",
    "| Round 1 on | Reviews | Blocking findings each | Reviews with a dispute | Cost each |",
    "| --- | --- | --- | --- | --- |",
    row("astra"),
    row("sol"),
    "",
    `Why Astra was chosen: ${by("astra")}. Why Sol: ${by("sol")}.`,
    "",
    "Astra gets the harder PRs, so more findings there do not show by themselves that it reviews better. Before changing the gate, look for bugs found after the merge of a PR Sol reviewed, and for Astra reviews that found nothing. The thresholds are in `review.gate` in `factory/factory.json`.",
  ].join("\n");
}

if (import.meta.main) {
  const { repo, review } = readConfig();
  const pages = gh<{ issue_url: string; created_at: string; body: string | null }[][]>([
    "api",
    "--paginate",
    "--slurp",
    `repos/${repo}/issues/comments?per_page=100`,
  ]);
  const comments = pages
    .flat()
    .map((c) => ({ pr: Number(c.issue_url.split("/").at(-1)), at: Date.parse(c.created_at), body: c.body ?? "" }));
  const reviews = gatedReviews(comments);
  const prs = new Set(reviews.map((r) => r.pr)).size;
  let issue: string | null = null;
  if (prs >= review.gate.reportAfterPrs) {
    // Closed ones too: the report is filed once.
    const filed = gh<{ title: string }[]>([
      "issue",
      "list",
      "--repo",
      repo,
      "--state",
      "all",
      "--search",
      `"${TITLE}" in:title`,
      "--json",
      "title",
    ]);
    const sessions = readSessions();
    // The report is filed once, so never without its costs: the next night tries again.
    if (sessions.length === 0) console.error("gate-report: OpenCode listed no sessions, so nothing is filed tonight");
    else if (!filed.some((found) => found.title === TITLE)) {
      const body = gateReport(reviews, sessions);
      const args = ["-f", `title=${TITLE}`, "-f", `body=${body}`, "-f", "labels[]=ready-for-human"];
      issue = gh<{ html_url: string }>(["api", `repos/${repo}/issues`, ...args]).html_url;
    }
  }
  print({ prs, issue });
}
