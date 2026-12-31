import { expect, test } from "bun:test";
import { type Comment, gatedReviews, gateReport } from "./gate-report";
import { type Gate, gateComment } from "./review-gate";

let clock = 0;
const says = (pr: number, body: string): Comment => ({ pr, at: ++clock, body });
const chose = (pr: number, choice: Gate["choice"], by: Gate["by"]) => says(pr, gateComment({ choice, by, reason: "why" }));
const reviewed = (pr: number, blocking: number, round = 1) =>
  says(pr, `<!-- factory:review round=${round} -->\n${"1. **Blocking** x\n".repeat(blocking)}`);

const comments = [
  reviewed(1, 9), // before the gate: not a gated review
  chose(1, "astra", "danger"),
  reviewed(1, 4),
  says(1, "<!-- factory:dispute round=1 -->\nno"),
  reviewed(1, 7, 2), // a later round
  chose(1, "sol", "size"), // the PR is reviewed again on a new head
  reviewed(1, 0),
  chose(2, "astra", "rater"),
  reviewed(2, 1),
  chose(3, "sol", "size"), // its review is still running
];

test("pairs each choice with the first-round review after it", () => {
  const found = gatedReviews(comments.toReversed());
  expect(found).toHaveLength(3);
  expect(found).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ pr: 1, choice: "astra", by: "danger", blocking: 4, disputed: true }),
      expect.objectContaining({ pr: 1, choice: "sol", by: "size", blocking: 0, disputed: false }),
      expect.objectContaining({ pr: 2, choice: "astra", by: "rater", blocking: 1, disputed: false }),
    ]),
  );
});

test("the report averages findings and cost per model, over the gated reviews alone", () => {
  // Comments are one tick apart: #1's Astra review ran from 2 to 3 and its Sol review from 6 to 7, #2's from 8 to 9.
  const session = (title: string, id: string, cost: number, created: number) => ({
    id: `${title}${id}${created}`,
    title,
    model: { id },
    cost,
    time: { created },
  });
  const report = gateReport(gatedReviews(comments), [
    session("tt-review: review-1", "gpt-6.3-astra", 0, 2.1), // refused by the quota
    session("tt-review: review-1", "gpt-6.3-astra", 1, 2.3), // the same review, which took two more sessions
    session("tt-review: review-1", "gpt-6.3-astra", 1, 2.6),
    session("tt-review: review-1@merge-pre-ready", "gpt-6.3-astra", 3, 8.5),
    session("tt-rereview: review-1", "gpt-6.2-sol", 0.5, 6.5),
    session("tt-review: review-1", "gpt-6.2-sol", 9, 2.5), // a review no gate chose
    session("tt-review: review-1", "gpt-6.2-sol", 9, 0.5), // before the gate
  ]);
  expect(report).toStartWith("2 PRs went through");
  expect(report).toContain("| Astra | 2 | 2.5 | 1 | $2.50 |");
  expect(report).toContain("| Sol | 1 | 0.0 | 0 | $0.50 |");
});
