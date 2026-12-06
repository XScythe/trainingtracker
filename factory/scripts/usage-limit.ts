// Finds a spent Claude usage limit in the factory's recently failed agent threads and records when it resets, so
// the factory waits it out once instead of every ticket and rework burning attempts against it. On 2026-12-06 one
// 5-hour limit cost 14 implement runs that died within a minute each, and two reviews sat 3.5 hours mid-rework.
// The agent's thread ends with a message like "You've hit your 5-hour limit · resets 1:50pm (Europe/Berlin)";
// a workflow only sees "the agent's turn was cut short", so this reads the threads.
// Prints {"until": <epoch ms or null>}; with --record it also stores it as `tt/limited-until` for dispatch.
// Usage: bun factory/scripts/usage-limit.ts [--record]
import { factoryDir, print, runIn } from "./lib";

const LIMITED_KEY = "tt/limited-until";
/** Threads updated this recently are read; older failures have been dealt with by earlier ticks. */
const RECENT_MS = 30 * 60 * 1000;
/** When the message names no reset time we can read, wait this long. */
const FALLBACK_MS = 60 * 60 * 1000;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const LIMIT = /hit your [\w -]*limit/i;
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
 * When the limit in `text` resets, as epoch ms, or null when `text` reports no limit. A time without a date is its
 * next occurrence after `now`; a date without a year is this year's, or next year's if that has passed. A limit
 * message whose reset cannot be read waits an hour.
 */
export function limitResetsAt(text: string, now: number): number | null {
  if (!LIMIT.test(text)) return null;
  const m = RESETS.exec(text);
  if (!m) return now + FALLBACK_MS;
  const [, monthName, dayText, hourText, minuteText, meridiem, zone] = m;
  const hour = (Number(hourText) % 12) + (meridiem.toLowerCase() === "pm" ? 12 : 0);
  const minute = Number(minuteText ?? 0);
  try {
    const today = new Date(now + offsetMs(zone, new Date(now)));
    const year = today.getUTCFullYear();
    if (monthName) {
      const month = MONTHS.indexOf(monthName.toLowerCase());
      const at = zoned(zone, year, month, Number(dayText), hour, minute);
      return at > now ? at : zoned(zone, year + 1, month, Number(dayText), hour, minute);
    }
    const at = zoned(zone, year, today.getUTCMonth(), today.getUTCDate(), hour, minute);
    return at > now ? at : zoned(zone, year, today.getUTCMonth(), today.getUTCDate() + 1, hour, minute);
  } catch {
    return now + FALLBACK_MS; // an unknown time zone
  }
}

/** The fields of a `t3 thread list --json` row this reads. */
type ThreadRow = { threadId: string; title: string; status: string; createdBy: string; updatedAt: string };
const LIVE = ["running", "starting", "waiting", "queued", "preparing"];

/** Factory agent threads that stopped recently: the ones a spent limit would have ended. */
export const recentlyStopped = (threads: readonly ThreadRow[], now: number): ThreadRow[] =>
  threads.filter(
    (t) =>
      t.createdBy === "system" &&
      t.threadId.startsWith("workflow:") &&
      t.title.startsWith("tt-") &&
      !LIVE.includes(t.status) &&
      now - Date.parse(t.updatedAt) < RECENT_MS,
  );

const t3Json = <T>(args: string[]): T | null => {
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
  const threads = t3Json<ThreadRow[]>(["thread", "list", "--json"]) ?? [];
  let until: number | null = null;
  for (const thread of recentlyStopped(threads, now)) {
    const shown = t3Json<{ messages: { role: string; text?: string }[] }>(["thread", "show", thread.threadId, "--json"]);
    for (const message of (shown?.messages ?? []).filter((m) => m.role === "assistant").slice(-3)) {
      const at = limitResetsAt(message.text ?? "", now);
      if (at !== null && at > now && (until === null || at > until)) until = at;
    }
  }
  if (until !== null && process.argv.includes("--record")) {
    const stored = runIn(factoryDir, ["t3", "workflow", "store", "set", LIMITED_KEY, String(until)]);
    if (!stored.ok) console.error(`usage-limit: could not record the limit: ${stored.err}`);
    else console.error(`usage-limit: Claude usage limit until ${new Date(until).toISOString()}`);
  }
  print({ until });
}
