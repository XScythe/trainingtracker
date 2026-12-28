// Ends the review runs whose pull request was merged or closed outside them. A review waits at its start while the factory
// is paused, and later for answers and usage limits, and nothing in those waits looks at the pull request: on 2026-12-28
// 57 reviews of merged pull requests still woke every hour to read the pause switch, and every sweep read each of them.
// Only a waiting or paused run is ended, and only once its pull request has been closed for a while: a review that has
// just merged its own pull request still has to deploy and dispatch. A running one finds the pull request closed itself.
// Whatever T3 or GitHub cannot say leaves the run for the next sweep; the script itself never fails.
// Usage: bun factory/scripts/end-closed-reviews.ts   Prints {"ended": [<run id>]}.
import { factoryDir, print, runIn } from "./lib";
import { t3Json } from "./usage-limit";

/** The fields of a `t3 workflow list --json` row this reads. */
type Run = { runId: string; workflow: string; status: string; subject?: { url?: string | null } | null };

const REVIEWS = ["tt-review", "tt-rereview"];
const CLOSED_FOR = 10 * 60 * 1000;

/** The review runs in `status`. Listed per status: an unfiltered list is capped at 500. */
const reviewsIn = (status: string): Run[] => {
  const rows = t3Json<Run[]>(["workflow", "list", "--status", status, "--json"]);
  return Array.isArray(rows) ? rows.filter((run) => run.status === status && REVIEWS.includes(run.workflow)) : [];
};

/** How a pull request ended ("merged", "closed"), once that is long enough ago; null while it is open or GitHub cannot say. */
const endOf = (url: string, now: number): string | null => {
  const { ok, out } = runIn(factoryDir, ["gh", "pr", "view", url, "--json", "state,closedAt", "--jq", '"\\(.state) \\(.closedAt)"']);
  const [state, closedAt] = out.trim().split(" ");
  if (!ok || (state !== "MERGED" && state !== "CLOSED")) return null;
  return now - Date.parse(closedAt ?? "") >= CLOSED_FOR ? state.toLowerCase() : null;
};

if (import.meta.main) {
  const now = Date.now();
  const ended: string[] = [];
  for (const run of [...reviewsIn("waiting"), ...reviewsIn("paused")]) {
    const url = run.subject?.url ?? "";
    // Never asked about anything else: `gh pr view ""` answers for the checkout's own branch.
    if (!/\/pull\/\d+/.test(url)) continue;
    const how = endOf(url, now);
    if (how === null) continue;
    const result = runIn(factoryDir, ["t3", "workflow", "cancel", run.runId, "--reason", `the pull request was ${how} outside this run`]);
    if (result.ok) ended.push(run.runId);
    else console.error(`end-closed-reviews: could not cancel ${run.runId}: ${result.err}`);
  }
  print({ ended });
}
