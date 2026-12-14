// Tells a silent stall: Claude never answered an agent's turn at all. On 2026-12-14 from 01:24 to 02:43 UTC no Claude
// agent on the host said a word; each new one "timed out while starting up" after 5 minutes. #131's re-review spent both
// of its risk attempts on that and sat paused for seven hours, though Claude answered again at 02:43. Such a pause is
// over once the Claude API has answered any turn since the stalled thread ended: resume-limited.ts then resumes the run.
// A thread counts only when all of: a factory thread that failed on the Claude provider, no assistant message in it at
// all (a turn the agent answered failed for a reason of its own), and T3 does not name a usage limit (usage-limit.ts
// judges those).
import { Database } from "bun:sqlite";
import { isFactoryThread, PROVIDER, RATE_LIMIT_ERROR, STATE_DB, type ThreadDetail } from "./usage-limit";

/** When the silently stalled thread in `shown` ended, as epoch ms; null when it is not one. */
export function silentStallEnd(shown: ThreadDetail | null): number | null {
  const thread = shown?.thread;
  if (!thread || !isFactoryThread(thread) || thread.status !== "failed" || thread.providerInstanceId !== PROVIDER) return null;
  if (RATE_LIMIT_ERROR.test(shown?.error ?? "")) return null;
  if ((shown?.messages ?? []).some((message) => message.role === "assistant")) return null;
  const ended = Date.parse(thread.updatedAt);
  return Number.isNaN(ended) ? null : ended;
}

/**
 * In the `message_id` of a message the model wrote: T3 keeps the Claude API's own `msg_…` id. What the CLI says in place
 * of an answer (a quota refusal, "API Error: …", "Please run /login") is an assistant message too, with a UUID instead,
 * and so never counts, whatever it says. Some genuine replies carry a UUID as well (on 2026-12-14, 71 of 3,455, mostly
 * answers to an expired monitor): those do not count either, so a run waits for the next one that does.
 */
const FROM_API = ":native-item:msg_";

/**
 * Whether T3 has stored a reply of the Claude API, in any thread, written after `since` (epoch ms): the provider answers
 * again. The turn it is in may have failed since. False when T3's database cannot say (stderr says why), so a run then
 * stays paused for the next sweep.
 */
export function claudeAnsweredSince(since: number): boolean {
  try {
    const db = new Database(STATE_DB, { readonly: true });
    try {
      const rows = db
        .query(
          `select 1 from orchestration_v2_projection_messages m join orchestration_v2_projection_runs r on r.run_id = m.run_id
           where m.role = 'assistant' and r.provider = ? and m.created_at > ? and instr(m.message_id, ?) > 0 limit 1`,
        )
        .all(PROVIDER, new Date(since).toISOString(), FROM_API);
      return rows.length > 0;
    } finally {
      db.close();
    }
  } catch (error) {
    console.error(`silent-stall: cannot read ${STATE_DB}: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}
