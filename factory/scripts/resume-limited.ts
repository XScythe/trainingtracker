// Resumes the factory runs a spent Claude usage limit paused, once that limit has reset. T3 retries a failed agent turn
// once, at once, so into the same limit, and then pauses the run until someone runs `t3 workflow resume`: on 2026-12-13
// five reviews paused on 2026-12-09 were still waiting. Resume starts a fresh turn, and a resumed run queues for its
// pool place again, so several at once still work within the pool.
// A run is resumed only when all of: it is a factory run paused because its agent's turn was cut short; that agent's
// thread ended with the provider's limit notice (usage-limit.ts decides) and its reset has passed; its pull request, if
// it is about one, is open; and no other run on that subject is running, waiting or just resumed.
// Whatever T3 or GitHub cannot say leaves the run paused for the next sweep; the script itself never fails.
// Usage: bun factory/scripts/resume-limited.ts   Prints {"resumed": [<run id>]}.
import { factoryDir, print, runIn } from "./lib";
import { resetOf, t3Json, type ThreadDetail } from "./usage-limit";

/** The fields of a `t3 workflow list --json` row, and of `t3 workflow show --json`, this reads. */
type Run = { runId: string; workflow: string; status: string; detail?: string | null; subject?: { url?: string | null } | null };
type RunDetail = { steps?: { kind: string; status: string; threadId?: string | null }[] };

/** How T3 words a pause after an agent's refused turns; "could not be started" leaves an earlier thread on the step. */
const CUT_SHORT = ": the agent's turn was cut short: ";

/** The factory runs in `status`, or null when T3 cannot say. Listed per status: an unfiltered list is capped at 500. */
const factoryRuns = (status: string): Run[] | null => {
  const rows = t3Json<Run[]>(["workflow", "list", "--status", status, "--json"]);
  return Array.isArray(rows) ? rows.filter((run) => run.status === status && run.workflow.startsWith("tt-")) : null;
};

/** Whether the limit that refused this run's last agent turn has reset. */
const limitHasReset = (run: Run, now: number): boolean => {
  const detail = t3Json<RunDetail>(["workflow", "show", run.runId, "--json"]);
  const thread = detail?.steps?.findLast((step) => step.kind === "agent" && step.status === "failed")?.threadId;
  if (!thread) return false;
  const { resetsAt } = resetOf(t3Json<ThreadDetail>(["thread", "show", thread, "--json"]));
  return resetsAt !== null && resetsAt <= now;
};

const stillOpen = (url: string) =>
  !/\/pull\/\d+$/.test(url) || runIn(factoryDir, ["gh", "pr", "view", url, "--json", "state", "--jq", ".state"]).out === "OPEN";

if (import.meta.main) {
  const now = Date.now();
  const resumed: string[] = [];
  const paused = factoryRuns("paused") ?? [];
  const running = factoryRuns("running");
  const waiting = factoryRuns("waiting");
  if (running && waiting) {
    const taken = new Set([...running, ...waiting].map((run) => run.subject?.url));
    // Newest first, so of two paused runs on one pull request the later one goes on.
    for (const run of paused) {
      const url = run.subject?.url ?? "";
      if (!run.detail?.includes(CUT_SHORT) || (url !== "" && taken.has(url))) continue;
      if (!limitHasReset(run, now) || !stillOpen(url)) continue;
      const result = runIn(factoryDir, ["t3", "workflow", "resume", run.runId]);
      if (!result.ok) {
        console.error(`resume-limited: could not resume ${run.runId}: ${result.err}`);
        continue;
      }
      if (url !== "") taken.add(url);
      resumed.push(run.runId);
    }
  }
  print({ resumed });
}
