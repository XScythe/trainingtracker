// Resumes the factory runs a spent Claude usage limit or Copilot quota (copilot-quota.ts) paused, once it has reset,
// and the runs a silent stall paused (Claude answered none of the agent's turns, silent-stall.ts), once Claude answers
// again. T3 retries a failed agent turn once, at once, so into the same limit, and then pauses the run until someone
// runs `t3 workflow resume`: on 2026-12-13 five reviews paused on 2026-12-09 were still waiting. Resume starts a fresh
// turn, and a resumed run queues for its pool place again, so several at once still work within the pool.
// A run is resumed only when all of: it is a factory run paused because its agent's turn was cut short; that agent's
// thread ended with the provider's limit notice (usage-limit.ts decides) or with Copilot's quota refusal
// (copilot-quota.ts decides) and its reset has passed, or it was never answered, the Claude API has answered a turn
// since, and the run has paused fewer than three times (an agent that stalls every time does not loop); its subject is
// a pull request GitHub calls open; and no other run on that pull request is running, waiting or just resumed. A pull
// request is its number, whatever URL a run's subject holds it under. A run with no pull request (triage, nightly)
// stays paused.
// Whatever T3 or GitHub cannot say leaves the run paused for the next sweep; the script itself never fails.
// Usage: bun factory/scripts/resume-limited.ts   Prints {"resumed": [<run id>]}.
import { factoryDir, print, runIn } from "./lib";
import { quotaResetsAt } from "./copilot-quota";
import { claudeAnsweredSince, silentStallEnd } from "./silent-stall";
import { resetOf, t3Json, type ThreadDetail } from "./usage-limit";

/** The fields of a `t3 workflow list --json` row, and of `t3 workflow show --json`, this reads. */
type Run = {
  runId: string;
  workflow: string;
  status: string;
  detail?: string | null;
  pauses?: number;
  subject?: { url?: string | null } | null;
};
type RunDetail = { steps?: { kind: string; status: string; threadId?: string | null }[] };

/** How T3 words a pause after an agent's refused turns; "could not be started" leaves an earlier thread on the step. */
const CUT_SHORT = ": the agent's turn was cut short: ";

/** The factory runs in `status`, or null when T3 cannot say. Listed per status: an unfiltered list is capped at 500. */
const factoryRuns = (status: string): Run[] | null => {
  const rows = t3Json<Run[]>(["workflow", "list", "--status", status, "--json"]);
  return Array.isArray(rows) ? rows.filter((run) => run.status === status && run.workflow.startsWith("tt-")) : null;
};

/** A silently stalled run is resumed only while it has paused fewer times than this. */
const STALL_PAUSES = 3;

/**
 * Whether what stopped this run's last agent turn is over: the limit or quota that refused it has reset, or Claude, which never
 * answered it, has answered a turn since.
 */
const pauseIsOver = (run: Run, now: number): boolean => {
  const detail = t3Json<RunDetail>(["workflow", "show", run.runId, "--json"]);
  const thread = detail?.steps?.findLast((step) => step.kind === "agent" && step.status === "failed")?.threadId;
  if (!thread) return false;
  const shown = t3Json<ThreadDetail>(["thread", "show", thread, "--json"]);
  const resetsAt = resetOf(shown).resetsAt ?? quotaResetsAt(shown);
  if (resetsAt !== null) return resetsAt <= now;
  const stalled = silentStallEnd(shown);
  return stalled !== null && (run.pauses ?? 0) < STALL_PAUSES && claudeAnsweredSince(stalled);
};

/**
 * The pull request a run's subject URL names, as the workflow reads it (its `prNumber`), or null. `tt-rereview` keeps
 * whatever URL it was started with (another casing, a tab, a query), so runs are matched by this, never by URL.
 */
const prOf = (run: Run): number | null => {
  const found = /\/pull\/(\d+)/.exec(run.subject?.url ?? "");
  return found ? Number(found[1]) : null;
};

/** The number GitHub gives the pull request of this run, when it says it is open; else null. */
const openPr = (run: Run): number | null => {
  // Never asked about anything else: `gh pr view ""` answers for the checkout's own branch.
  if (prOf(run) === null) return null;
  const url = run.subject?.url ?? "";
  const [state, number] = runIn(factoryDir, [
    "gh",
    "pr",
    "view",
    url,
    "--json",
    "state,number",
    "--jq",
    '"\\(.state) \\(.number)"',
  ]).out.split(" ");
  return state === "OPEN" ? Number(number) : null;
};

if (import.meta.main) {
  const now = Date.now();
  const resumed: string[] = [];
  const paused = factoryRuns("paused") ?? [];
  const running = factoryRuns("running");
  const waiting = factoryRuns("waiting");
  if (running && waiting) {
    const taken = new Set([...running, ...waiting].map(prOf));
    // Newest first, so of two paused runs on one pull request the later one goes on.
    for (const run of paused) {
      if (!run.detail?.includes(CUT_SHORT) || !pauseIsOver(run, now)) continue;
      const pr = openPr(run);
      if (pr === null || taken.has(pr)) continue;
      const result = runIn(factoryDir, ["t3", "workflow", "resume", run.runId]);
      if (!result.ok) {
        console.error(`resume-limited: could not resume ${run.runId}: ${result.err}`);
        continue;
      }
      taken.add(pr);
      resumed.push(run.runId);
    }
  }
  print({ resumed });
}
