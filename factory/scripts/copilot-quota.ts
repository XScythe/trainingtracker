// Tells a spent Copilot quota, which ends the reviews that run through OpenCode. On 2026-12-21 it refused #165's review
// four times ("You have exceeded your monthly quota"), and nothing would have resumed it after the reset. The quota is a
// month's: OpenCode's own retry time on that day was 2027-01-01T00:00:00Z. T3 keeps the refusal but not that time, so
// it is worked out here: the first of the month after the refusal, UTC.
// It never sets `tt/limited-until`: that is Claude's, and tickets go on being built while reviews wait for this one.
import { Database } from "bun:sqlite";
import { isFactoryThread, STATE_DB, type ThreadDetail } from "./usage-limit";

const MONTHLY_QUOTA = /\bexceeded your monthly quota\b/i;

/** When T3 saw the latest turn of a thread end, as epoch ms; null (and why, on stderr) when its database cannot say. */
function endedAt(runId: string): number | null {
  try {
    const db = new Database(STATE_DB, { readonly: true });
    try {
      const row = db.query("select completed_at as at from orchestration_v2_projection_runs where run_id = ?").get(runId) as {
        at: string | null;
      } | null;
      const at = Date.parse(row?.at ?? "");
      if (!Number.isNaN(at)) return at;
      console.error(`copilot-quota: ${STATE_DB} has no end for ${runId}`);
      return null;
    } finally {
      db.close();
    }
  } catch (error) {
    console.error(`copilot-quota: cannot read ${STATE_DB}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** When the Copilot quota that ended this factory thread resets, as epoch ms; null when none did or its end is unknown. */
export function quotaResetsAt(shown: ThreadDetail | null): number | null {
  const thread = shown?.thread;
  if (!thread?.latestRunId || !isFactoryThread(thread) || thread.status !== "failed") return null;
  if (!thread.model?.startsWith("github-copilot/") || !MONTHLY_QUOTA.test(shown?.error ?? "")) return null;
  // The end of the turn, not the thread's `updatedAt`, which T3 moves on for days (into the next month, even).
  const at = endedAt(thread.latestRunId);
  if (at === null) return null;
  const refused = new Date(at);
  return Date.UTC(refused.getUTCFullYear(), refused.getUTCMonth() + 1, 1);
}
