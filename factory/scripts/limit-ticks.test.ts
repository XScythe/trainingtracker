// One notice, read tick after tick: the reset it names is resolved once, from when it was written, and expires for good.
// Every reset form the parser reads, through both callers of the recorder (tt-reap, and tt-implement on its own
// failed attempt), with the real usage-limit.ts on a synthetic T3 (limit-world.ts), and what tt-dispatch then does.
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, setSystemTime, test } from "bun:test";
import { readConfig } from "./lib";
import { limitWorld, type LimitWorld } from "./limit-world";
import { type Call, runWorkflow, script, scriptCalls } from "./workflow-harness";

setDefaultTimeout(120_000); // the recorder runs as its own process at every tick

const OBSERVED = Date.parse("2026-12-06T10:00:00Z"); // 11:00 in Berlin
const MINUTE = 60_000;
const forms: [string, string, string][] = [
  ["a time", "You've hit your 5-hour limit · resets 1:50pm (Europe/Berlin)", "2026-12-06T12:50:00Z"],
  ["a time with no minutes", "You've hit your 5-hour limit · resets 1pm (Europe/Berlin)", "2026-12-06T12:00:00Z"],
  ["a time that is tomorrow's", "You've hit your 5-hour limit · resets 1am (Europe/Berlin)", "2026-12-07T00:00:00Z"],
  ["a date", "You've hit your weekly limit · resets Dec 8, 5am (Europe/Berlin)", "2026-12-08T04:00:00Z"],
  ["a date with at", "You've hit your weekly limit · resets December 8 at 5am (Europe/Berlin)", "2026-12-08T04:00:00Z"],
  ["a date that is next year's", "You've hit your weekly limit · resets Dec 1, 5am (Europe/Berlin)", "2027-12-01T04:00:00Z"],
  ["no reset", "You've hit your 5-hour limit", "2026-12-06T11:00:00Z"],
  ["a reset without a zone", "You've hit your 5-hour limit · resets 1pm", "2026-12-06T11:00:00Z"],
  ["an unknown zone", "You've hit your 5-hour limit · resets 1pm (Mars/Olympus)", "2026-12-06T11:00:00Z"],
  ["a date that does not exist", "You've hit your weekly limit · resets Feb 31, 5am (Europe/Berlin)", "2026-12-06T11:00:00Z"],
];

let t3: LimitWorld;
beforeEach(() => {
  t3 = limitWorld();
});
afterEach(() => {
  setSystemTime();
  t3.dispose();
});

const config = readConfig();
const journal = {
  config: JSON.stringify({ ...config, throttle: { ...config.throttle, dispatchEnabled: true, maxParallelImplementations: 1 } }),
};
const respond = (now: number) => (call: Call) => {
  const name = script(call)?.name;
  if (name === "usage-limit.ts") return t3.record(now, ...script(call)!.args).out;
  if (name === "live-implementers.ts") return JSON.stringify({ live: 0, unrepresented: 0, reaped: [], unstopped: [] });
  if (name === "ready-tickets.ts") return JSON.stringify([{ number: 1, url: "u1", title: "t" }]);
  if (name === "end-closed-reviews.ts") return JSON.stringify({ ended: [] });
  if (name === "resume-limited.ts") return JSON.stringify({ resumed: [] });
  return undefined;
};

type Caller = (
  thread: string,
  now: number,
) => Promise<{ calls: Call[]; stopped?: string; result?: unknown; starts: { workflow?: string }[] }>;
const callers: [string, Caller][] = [
  ["tt-reap", (_thread, now) => runWorkflow("tt-reap", 4, {}, { respond: respond(now) })],
  [
    "tt-implement",
    (thread, now) =>
      runWorkflow(
        "tt-implement",
        4,
        { number: 74, url: "u74", title: "t" },
        {
          attempt: { outcome: "failed", reason: "cut short", thread: { threadId: thread } },
          respond: respond(now),
        },
      ),
  ],
];
const dispatch = (now: number) =>
  runWorkflow("tt-dispatch", 6, {}, { store: { "tt/limited-until": t3.stored() }, respond: respond(now), journal });

describe.each(callers)("%s reading one notice on successive ticks", (caller, read) => {
  test.each(forms)("%s", async (_form, text, iso) => {
    const deadline = Date.parse(iso);
    const ticks = [OBSERVED + MINUTE, deadline - MINUTE, deadline, deadline + MINUTE, deadline + 24 * 60 * MINUTE];
    for (const now of ticks) {
      setSystemTime(new Date(now));
      // T3 touched the thread a minute ago, so every tick reads it again: the worst case for a reader.
      const thread = t3.thread({ id: "a", at: OBSERVED, updatedAt: now - MINUTE, text });
      const run = await read(thread, now);
      const next = await dispatch(now);
      expect(scriptCalls(run.calls, "usage-limit.ts")).toHaveLength(1);
      const waiting = now < deadline;
      // tt-reap wakes the factory at a reset it found; one that has passed wakes nothing.
      if (caller === "tt-reap") expect(run.starts.map((w) => w.workflow)).toEqual(waiting ? ["tt-wake"] : []);
      else expect(run.stopped).toBe(waiting ? `usage limit until ${new Date(deadline).toISOString()}` : "implementer failed: cut short");
      expect(next.started).toHaveLength(waiting ? 0 : 1);
      expect(next.skipped).toBe(waiting ? `Claude usage limit until ${new Date(deadline).toISOString()}` : undefined);
    }
    expect(t3.sets()).toEqual([deadline]);
  });

  test.each(forms)("%s, first read only after the reset, pauses nothing", async (_form, text, iso) => {
    const now = Date.parse(iso) + MINUTE;
    setSystemTime(new Date(now));
    await read(t3.thread({ id: "a", at: OBSERVED, updatedAt: now - MINUTE, text }), now);
    expect(t3.sets()).toEqual([]);
    expect((await dispatch(now)).started).toHaveLength(1);
  });
});
