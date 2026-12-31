// Finds a spent Claude usage limit in the factory's failed agent threads and records when it resets, so the factory
// waits it out once instead of every ticket and rework burning attempts against it. On 2026-12-06 one 5-hour limit cost
// 14 implement runs that died within a minute each, and two reviews sat 3.5 hours mid-rework.
// A workflow only sees "the agent's turn was cut short", so this reads the threads. A thread counts only when the
// provider itself ended it: failed on the Claude provider with a rate-limit error, its final message the notice and
// nothing else ("You've hit your 5-hour limit · resets 1:50pm (Europe/Berlin)"). A reply that quotes a notice, a thread
// that completed, was cancelled or idled, and another provider's thread are not limits.
// A reset is anchored to when T3 stored the notice, never to the clock of the tick that reads it: ticks re-read one
// notice for half an hour, and a clock-anchored reader re-armed an expired reset for tomorrow, next year or another
// hour. The thread's `updatedAt` is not that time: it moves on after the notice (on 2026-12-06 a thread read as updated
// 16 minutes after the reset it announced). `t3 thread show` prints no message times, so this reads the message's row
// from T3's state database, read-only. When that fails nothing is recorded and stderr says why.
// Prints {"until": <epoch ms or null>, "settled": <boolean>}; with --record it also raises `tt/limited-until` for dispatch
// (never lowers it). `settled` is false when something could not be read or stored (the listing, a thread, a notice's
// time, the record), so `until: null` then means "unknown", and the caller scans the same interval again.
// Usage: bun factory/scripts/usage-limit.ts [--record] [--since <epoch ms>] [--thread <thread id>]
//   --since: when the last settled scan began; every failure from then on is read, however long ago that was.
//   --thread: read that thread alone (the attempt a run is deciding about) instead of every recent failed thread.
import { Database } from "bun:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import { factoryDir, print, runIn } from "./lib";

const LIMITED_KEY = "tt/limited-until";
/** Every scan reads at least this far back; `--since` takes it further, to the last settled scan. */
const RECENT_MS = 30 * 60 * 1000;
/** The longest Claude limit is a week, so a notice older than this has reset whatever `--since` says. */
const LONGEST_LIMIT_MS = 8 * 24 * 60 * 60 * 1000;
/** When the message names no reset time we can read, wait this long. */
const FALLBACK_MS = 60 * 60 * 1000;
/** The notice names a minute: one written during that minute means that reset, not tomorrow's. */
const MINUTE_MS = 60 * 1000;
/** T3's state database; `T3CODE_HOME` moves it, as it does for the `t3` CLI. */
export const STATE_DB = join(process.env.T3CODE_HOME ?? join(homedir(), ".t3"), "userdata", "statev2.sqlite");

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/**
 * The provider's whole notice: one line, nothing before it, and after it at most a short reset ("resets <when> (<zone>)",
 * either part possibly unreadable). Text that goes on after the zone is a sentence about a notice.
 */
const NOTICE = /^you(?:'|\u2019)ve hit your [\w -]*limit(?:\s*\u00b7\s*resets [\w ,:]{1,30}(?:\([^()\n]*\))?)?\.?$/i;
const RESETS =
  /resets\s+(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*\(([^)]+)\)/i;

/** The UTC offset of `zone` at `at`, in ms (positive east of UTC). */
const offsetMs = (zone: string, at: Date): number => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(at)
      .map((p) => [p.type, Number(p.value)]),
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - at.getTime();
};

/** A wall-clock time in `zone` as epoch ms. */
const zoned = (zone: string, year: number, month: number, day: number, hour: number, minute: number): number => {
  const guess = Date.UTC(year, month, day, hour, minute);
  return guess - offsetMs(zone, new Date(guess - offsetMs(zone, new Date(guess))));
};

/**
 * When the limit in `text` resets, as epoch ms, or null when `text` is not the provider's notice (a reply that merely
 * mentions or quotes one is not). `observedAt` is when the notice was written: a time without a date is its next
 * occurrence from that minute on, a date without a year is the observation's year or the next if it had passed by then,
 * and a notice whose reset cannot be read (no time, no zone, an unknown zone, a date that does not exist) waits an hour
 * from it. The result never depends on when it is read.
 */
export function limitResetsAt(text: string, observedAt: number): number | null {
  const notice = text.trim();
  if (!NOTICE.test(notice)) return null;
  const m = RESETS.exec(notice);
  if (!m) return observedAt + FALLBACK_MS;
  const [, monthName, dayText, hourText, minuteText, meridiem, zone] = m;
  const hour = (Number(hourText) % 12) + (meridiem.toLowerCase() === "pm" ? 12 : 0);
  const minute = Number(minuteText ?? 0);
  const unreadable = observedAt + FALLBACK_MS;
  if (hour > 23 || minute > 59) return unreadable;
  try {
    const today = new Date(observedAt + offsetMs(zone, new Date(observedAt)));
    const year = today.getUTCFullYear();
    if (monthName) {
      const month = MONTHS.indexOf(monthName.toLowerCase());
      const day = Number(dayText);
      if (new Date(Date.UTC(year, month, day)).getUTCMonth() !== month) return unreadable; // Feb 31
      const at = zoned(zone, year, month, day, hour, minute);
      if (at + MINUTE_MS > observedAt) return at;
      return new Date(Date.UTC(year + 1, month, day)).getUTCMonth() === month
        ? zoned(zone, year + 1, month, day, hour, minute)
        : unreadable;
    }
    const at = zoned(zone, year, today.getUTCMonth(), today.getUTCDate(), hour, minute);
    return at + MINUTE_MS > observedAt ? at : zoned(zone, year, today.getUTCMonth(), today.getUTCDate() + 1, hour, minute);
  } catch {
    return unreadable; // an unknown time zone
  }
}

/** The fields of a `t3 thread list --json` row, and of the `thread` in `t3 thread show --json`, this reads. */
export type ThreadFields = {
  threadId: string;
  title: string;
  status: string;
  createdBy: string;
  providerInstanceId: string;
  updatedAt: string;
  latestRunId?: string | null;
  /** The model it ran on (`github-copilot/gpt-6.2-sol`), as `thread show` prints it. */
  model?: string | null;
};
/** What `t3 thread show <id> --json` prints that this reads: `error` is T3's own reason the thread failed. */
export type ThreadDetail = {
  thread?: ThreadFields;
  error?: string | null;
  messages?: { role: string; runId?: string | null; text?: string }[];
};
/** The only provider a Claude usage limit can end a thread of. */
export const PROVIDER = "claudeAgent";
export const RATE_LIMIT_ERROR = /\b(rate|usage) limit\b/i;

/** A factory agent thread: T3 made it for a `tt-` workflow's agent; a person's thread never matches. */
export const isFactoryThread = (thread: ThreadFields) =>
  thread.createdBy === "system" && thread.threadId.startsWith("workflow:") && thread.title.startsWith("tt-");

/**
 * Failed Claude factory agent threads that stopped in the last half hour, or since `since` when that is earlier: the ones
 * a spent limit would have ended and no settled scan has read.
 */
export const recentlyStopped = (threads: readonly ThreadFields[], now: number, since = now): ThreadFields[] => {
  const from = Math.max(now - LONGEST_LIMIT_MS, Math.min(now - RECENT_MS, since));
  return threads.filter(
    (t) => isFactoryThread(t) && t.status === "failed" && t.providerInstanceId === PROVIDER && Date.parse(t.updatedAt) >= from,
  );
};

/** The final message of a thread the provider ended with a limit. */
type Notice = { threadId: string; runId: string; text: string };

/**
 * The notice that ended this thread, or null when the provider did not end it with a limit. Genuine means all of: a
 * factory thread that failed on the Claude provider, T3's own failure reason names a rate or usage limit, and the
 * thread's final message is the assistant's notice, from its latest run, and nothing else. Anything a reply can say is
 * not enough: the agents quote notices in tests, tickets and reviews.
 */
export function endingNotice(shown: ThreadDetail): Notice | null {
  const thread = shown.thread;
  if (!thread || !isFactoryThread(thread) || thread.status !== "failed" || thread.providerInstanceId !== PROVIDER) return null;
  if (!RATE_LIMIT_ERROR.test(shown.error ?? "")) return null;
  const last = shown.messages?.at(-1);
  if (last?.role !== "assistant" || !last.runId || last.runId !== thread.latestRunId) return null;
  const text = (last.text ?? "").trim();
  return NOTICE.test(text) ? { threadId: thread.threadId, runId: last.runId, text } : null;
}

/** When T3 stored this notice, as epoch ms; null (and why, on stderr) when its database cannot say. */
function writtenAt(notice: Notice): number | null {
  try {
    const db = new Database(STATE_DB, { readonly: true });
    try {
      const [row] = db
        .query(
          `select created_at as at, json_extract(payload_json, '$.text') as text from orchestration_v2_projection_messages
           where thread_id = ? and run_id = ? and role = 'assistant' order by created_at desc, message_id desc limit 1`,
        )
        .all(notice.threadId, notice.runId) as { at: string; text: string }[];
      const at = row?.text.trim() === notice.text ? Date.parse(row.at) : Number.NaN;
      if (!Number.isNaN(at)) return at;
      console.error(`usage-limit: ${STATE_DB} has no time for the notice of ${notice.threadId}`);
      return null;
    } finally {
      db.close();
    }
  } catch (error) {
    console.error(`usage-limit: cannot read ${STATE_DB}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * When the limit that ended this thread resets (`resetsAt`, null when none did). `read` is false when that cannot be
 * told: T3 did not show the thread, or its notice cannot be dated.
 */
export function resetOf(shown: ThreadDetail | null): { read: boolean; resetsAt: number | null } {
  if (!shown?.thread) return { read: false, resetsAt: null };
  const notice = endingNotice(shown);
  if (!notice) return { read: true, resetsAt: null };
  const observedAt = writtenAt(notice);
  return observedAt === null ? { read: false, resetsAt: null } : { read: true, resetsAt: limitResetsAt(notice.text, observedAt) };
}

export const t3Json = <T>(args: string[]): T | null => {
  const r = runIn(factoryDir, ["t3", ...args]);
  if (!r.ok) return null;
  try {
    return JSON.parse(r.out) as T;
  } catch {
    return null;
  }
};

if (import.meta.main) {
  const now = Date.now();
  const option = (name: string) => {
    const at = process.argv.indexOf(name);
    return at >= 0 ? (process.argv[at + 1] ?? "") : null;
  };
  const only = option("--thread");
  const since = Number(option("--since") ?? Number.NaN);
  let settled = true;
  let ids: string[];
  if (only !== null) ids = [only];
  else {
    const listed = t3Json<unknown>(["thread", "list", "--json"]);
    if (!Array.isArray(listed)) settled = false;
    ids = Array.isArray(listed)
      ? recentlyStopped(listed as ThreadFields[], now, Number.isFinite(since) ? since : now).map((thread) => thread.threadId)
      : [];
  }
  let until: number | null = null;
  for (const id of ids) {
    const { read, resetsAt } = resetOf(id === "" ? null : t3Json<ThreadDetail>(["thread", "show", id, "--json"]));
    if (!read) settled = false;
    if (resetsAt !== null && resetsAt > now && (until === null || resetsAt > until)) until = resetsAt;
  }
  if (until !== null && process.argv.includes("--record")) {
    const kept = (t3Json<{ key: string; value: unknown }[]>(["workflow", "store", "list", "--json"]) ?? []).find(
      (e) => e.key === LIMITED_KEY,
    );
    if (typeof kept?.value === "number" && kept.value >= until) {
      console.error(`usage-limit: Claude usage limit already recorded until ${new Date(kept.value).toISOString()}`);
    } else {
      const stored = runIn(factoryDir, ["t3", "workflow", "store", "set", LIMITED_KEY, String(until)]);
      if (!stored.ok) {
        settled = false;
        console.error(`usage-limit: could not record the limit: ${stored.err}`);
      } else console.error(`usage-limit: Claude usage limit until ${new Date(until).toISOString()}`);
    }
  }
  print({ until, settled });
}
