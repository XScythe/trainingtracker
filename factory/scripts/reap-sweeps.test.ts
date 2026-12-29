// tt-reap (v2 on) sweeps rarely, so no sweep may be taken as done unless it was: the usage-limit scan reaches back to the last
// scan that read everything, and a census that was unavailable, incomplete or left an orphan (too young to judge, or not
// confirmed stopped) is run again at the next tick, whoever ran it. The real workflows and the real usage-limit.ts and
// live-implementers.ts, end-closed-reviews.ts and resume-limited.ts run on a synthetic T3 (limit-world.ts); the workflow store is carried between runs as it is.
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readConfig } from "./lib";
import { type FakeRun, type FakeThread, limitWorld, type LimitWorld, type T3Command } from "./limit-world";
import { type Call, type Outcome, runWorkflow, script, scriptCalls } from "./workflow-harness";

setDefaultTimeout(120_000); // the scripts run as their own processes at every tick

const MINUTE = 60_000;
const SECOND = 1_000;
const NOW = Date.parse("2026-12-07T12:00:00Z");
const SERVER = NOW - 3 * 60 * MINUTE;
const WEEKLY = "You've hit your weekly limit · resets Dec 11, 5am (Europe/Berlin)";
const RESET = Date.parse("2026-12-11T04:00:00Z");

let t3: LimitWorld;
let store: Record<string, unknown>;
beforeEach(() => {
  t3 = limitWorld();
  store = {};
});
afterEach(() => t3.dispose());

type Tick = {
  /** When the T3 server now running started. */
  server?: number;
  /** How long after the tick's clock read the usage-limit scan runs: the census ran first. */
  delay?: number;
  /** A script that crashes instead of answering. */
  crash?: string;
};
const respond =
  (now: number, { delay = 0, crash }: Tick = {}) =>
  (call: Call) => {
    const ran = script(call);
    if (!ran) return undefined;
    if (ran.name === crash) return new Error(`${crash} crashed`);
    if (ran.name === "usage-limit.ts") return t3.record(now + delay, ...ran.args).out;
    if (ran.name === "live-implementers.ts") return t3.census(now).out;
    if (ran.name === "end-closed-reviews.ts") return t3.endClosed(now).out;
    if (ran.name === "resume-limited.ts") return t3.resume(now).out;
    if (ran.name === "ready-tickets.ts") return "[]";
    return undefined;
  };
/** Runs a workflow on the store the earlier runs left, and keeps what it wrote. */
const go = async (name: string, version: number, payload: unknown, world: Parameters<typeof runWorkflow>[3]): Promise<Outcome> => {
  const run = await runWorkflow(name, version, payload, { ...world, store });
  store = { ...store, ...run.stored };
  return run;
};
const reap = (now: number, tick: Tick = {}) =>
  go("tt-reap", 4, {}, { journal: { clock: JSON.stringify({ now, serverStart: tick.server ?? SERVER }) }, respond: respond(now, tick) });
const wake = (now: number) =>
  go("tt-wake", 1, { until: now, reason: "usage limit reset", sweep: true }, { journal: { now }, respond: respond(now) });
const dispatch = (now: number) => {
  const config = readConfig();
  const journal = { config: JSON.stringify({ ...config, throttle: { ...config.throttle, dispatchEnabled: true } }) };
  return go("tt-dispatch", 6, {}, { journal, respond: respond(now) });
};

/** Two ticks, the first as of a new server: what is left is a reaper with nothing pending, whose last sweep was at `at`. */
const sweptClean = async (at: number) => {
  await reap(at - 2 * MINUTE);
  await reap(at);
};
const swept = (run: Outcome) => scriptCalls(run.calls, "live-implementers.ts").length === 1;
const reaped = (run: Outcome) => (run.result as { reaped?: number } | undefined)?.reaped ?? 0;
const quiet = "nothing to reap";

/** A factory thread whose turn is live and that no run owns; `stops` lets a census confirm it stopped. */
const orphan = (id: string, over: Partial<FakeThread> = {}) =>
  t3.thread({ id, at: NOW - 60 * MINUTE, status: "running", error: null, text: "working", stops: true, ...over });
const failedOnLimit = (id: string, at: number, title = "tt-implement: implement") => t3.thread({ id, at, title, text: WEEKLY });

// ---------- The usage-limit scan ----------

const FAILURES = [
  "tt-triage: triage",
  "tt-implement: implement",
  "tt-review: review-1",
  "tt-review: rework-1",
  "tt-review: check-fix-3-1",
  "tt-review: risk",
  "tt-rereview: rework-1",
  "tt-nightly: retro",
];

describe("a limit that struck between two sweeps is found by the later one", () => {
  test.each(FAILURES)("%s failing just after a sweep, the next sweep 30 minutes and 2 seconds later", async (title) => {
    await sweptClean(NOW);
    failedOnLimit("b", NOW + SECOND, title);
    const run = await reap(NOW + 30 * MINUTE + 2 * SECOND);
    expect(t3.stored()).toBe(RESET);
    expect(run.starts.map((s) => s.key)).toEqual([`limit-reset/${RESET}`]);
  });

  test.each([
    ["the census took 90 seconds before the scan", 30 * MINUTE, 90 * SECOND],
    ["the scheduler ran the tick minutes late", 37 * MINUTE, 0],
    ["the factory was down for five hours", 5 * 60 * MINUTE, 0],
    ["the factory was down for three days", 3 * 24 * 60 * MINUTE, 0],
  ])("when %s", async (_why, later, delay) => {
    await sweptClean(NOW);
    failedOnLimit("b", NOW + SECOND);
    await reap(NOW + later, { delay });
    expect(t3.stored()).toBe(RESET);
  });

  test("a failure in the same instant as the sweep before, after it listed the threads", async () => {
    await sweptClean(NOW);
    failedOnLimit("b", NOW);
    await reap(NOW + 45 * MINUTE);
    expect(t3.stored()).toBe(RESET);
  });

  const unreadable: [string, () => void, () => void][] = [
    ["list the threads", () => t3.breaks("thread list"), () => t3.mends("thread list")],
    ["show the failed thread", () => t3.breaks("thread show"), () => t3.mends("thread show")],
    ["date the notice", () => t3.loseDatabase(), () => t3.findDatabase()],
    ["store the limit", () => t3.breaks("workflow store set"), () => t3.mends("workflow store set")],
  ];
  test.each(unreadable)("a sweep that could not %s is tried again at the next tick, and nothing slides out", async (_what, lose, find) => {
    await sweptClean(NOW);
    failedOnLimit("b", NOW + SECOND);
    lose();
    const first = await reap(NOW + 30 * MINUTE);
    expect(first.skipped).not.toBe("swept (backstop): nothing to stop");
    expect(t3.stored()).toBeUndefined();
    // Still unreadable an hour on: every tick tries again.
    expect(swept(await reap(NOW + 32 * MINUTE))).toBe(true);
    expect(swept(await reap(NOW + 90 * MINUTE))).toBe(true);
    find();
    await reap(NOW + 92 * MINUTE);
    expect(t3.stored()).toBe(RESET);
  });

  test("a sweep whose scan crashed leaves its interval to the next", async () => {
    await sweptClean(NOW);
    failedOnLimit("b", NOW + SECOND);
    expect((await reap(NOW + 30 * MINUTE, { crash: "usage-limit.ts" })).failed).toBeDefined();
    await reap(NOW + 50 * MINUTE);
    expect(t3.stored()).toBe(RESET);
  });

  test("the first sweep ever, unable to list the threads, keeps what it meant to read", async () => {
    failedOnLimit("b", NOW - 20 * MINUTE);
    t3.breaks("thread list");
    await reap(NOW);
    t3.mends("thread list");
    await reap(NOW + 40 * MINUTE);
    expect(t3.stored()).toBe(RESET);
  });

  test("an implement run whose own scan could not read its thread leaves the limit to the next sweep", async () => {
    await reap(NOW);
    const id = failedOnLimit("b", NOW + SECOND);
    t3.breaks("thread show");
    const run = await go(
      "tt-implement",
      4,
      { number: 74, url: "u74", title: "t" },
      {
        attempt: { outcome: "failed", reason: "cut short", thread: { threadId: id } },
        respond: respond(NOW + 2 * SECOND),
      },
    );
    expect(run.stopped).toBe("implementer failed: cut short");
    t3.mends("thread show");
    await reap(NOW + 41 * MINUTE);
    expect(t3.stored()).toBe(RESET);
  });
});

// ---------- The census ----------

/** Ticks every two minutes from `from` to `to`. Once a tick stopped the orphan "a", T3 no longer lists it as live. */
const ticks = async (from: number, to: number, tick: Tick = {}) => {
  const seen: { minute: number; run: Outcome }[] = [];
  for (let now = from; now <= to; now += 2 * MINUTE) {
    const run = await reap(now, tick);
    if (reaped(run) > 0) orphan("a", { status: "interrupted" });
    seen.push({ minute: (now - from) / MINUTE, run });
  }
  return seen;
};
const stoppedAt = (seen: { minute: number; run: Outcome }[]) => seen.filter((s) => reaped(s.run) > 0).map((s) => s.minute);

describe("an orphan too young to judge keeps the sweep pending until it can be judged", () => {
  test("a thread created a minute before a restart is stopped at the first tick past its grace period", async () => {
    await sweptClean(NOW - 10 * MINUTE);
    orphan("a", { at: NOW - MINUTE });
    const seen = await ticks(NOW, NOW + 20 * MINUTE, { server: NOW });
    expect(stoppedAt(seen)).toEqual([16]);
    expect(seen[1].run.skipped).toContain("not finished");
    expect(seen.at(-1)!.run.skipped).toBe(quiet);
  });

  test("found by the backstop sweep, long after any restart", async () => {
    await sweptClean(NOW - 30 * MINUTE);
    orphan("a", { at: NOW - MINUTE });
    expect(stoppedAt(await ticks(NOW, NOW + 18 * MINUTE))).toEqual([16]);
  });

  test("found by the sweep of a usage-limit reset, minutes after reap's own", async () => {
    await sweptClean(NOW - 2 * MINUTE);
    orphan("a", { at: NOW - MINUTE });
    await wake(NOW);
    expect(stoppedAt(await ticks(NOW + MINUTE, NOW + 19 * MINUTE))).toEqual([14]);
  });

  test("missed by both a reset's sweep and the dispatch it starts", async () => {
    await sweptClean(NOW - 2 * MINUTE);
    orphan("a", { at: NOW - MINUTE });
    await wake(NOW);
    await dispatch(NOW);
    expect(stoppedAt(await ticks(NOW + MINUTE, NOW + 19 * MINUTE))).toEqual([14]);
  });

  test("found by a dispatch census, minutes after reap's sweep", async () => {
    await sweptClean(NOW - 2 * MINUTE);
    orphan("a", { at: NOW - MINUTE });
    await dispatch(NOW);
    expect(stoppedAt(await ticks(NOW + MINUTE, NOW + 19 * MINUTE))).toEqual([14]);
  });
});

const LIVE_RUN: FakeRun = { runId: "r1", workflow: "tt-review", status: "running" };
const broken = (what: T3Command) => ({ lose: () => t3.breaks(what), find: () => t3.mends(what) });
const censuses: { why: string; lose: () => void; find: () => void }[] = [
  { why: "the thread list is unavailable", ...broken("thread list") },
  { why: "the run list is unavailable", ...broken("workflow list") },
  { why: "a live run cannot be shown", lose: () => t3.runs([{ ...LIVE_RUN, show: "fail" }]), find: () => t3.runs([LIVE_RUN]) },
  { why: "a live run's detail is not JSON", lose: () => t3.runs([{ ...LIVE_RUN, show: "{cut" }]), find: () => t3.runs([LIVE_RUN]) },
  { why: "a live run's detail is empty", lose: () => t3.runs([{ ...LIVE_RUN, show: "" }]), find: () => t3.runs([LIVE_RUN]) },
  { why: "an orphan's stop cannot be confirmed", lose: () => orphan("a", { stops: false }), find: () => orphan("a") },
  { why: "an orphan's detail cannot be read", lose: () => t3.breaks("thread show"), find: () => t3.mends("thread show") },
];

describe("a census that could not settle everything is not taken as an empty one", () => {
  test.each(censuses)("$why: not reported as nothing to stop, and run again until it settles", async ({ lose, find }) => {
    await sweptClean(NOW - 30 * MINUTE);
    orphan("a");
    lose();
    const first = await reap(NOW);
    expect(first.skipped).toContain("not finished");
    expect(swept(await reap(NOW + 2 * MINUTE))).toBe(true);
    expect(swept(await reap(NOW + 4 * MINUTE))).toBe(true);
    find();
    expect(reaped(await reap(NOW + 6 * MINUTE))).toBe(1);
    expect((await reap(NOW + 8 * MINUTE)).skipped).toBe(quiet);
  });

  test.each(censuses)("$why at a usage-limit reset: the next tick sweeps again", async ({ lose }) => {
    await sweptClean(NOW - 2 * MINUTE);
    orphan("a");
    lose();
    await wake(NOW);
    expect(swept(await reap(NOW + MINUTE))).toBe(true);
    expect(swept(await reap(NOW + 3 * MINUTE))).toBe(true);
  });

  test.each(censuses)("$why at a dispatch: the next tick sweeps again", async ({ lose }) => {
    await sweptClean(NOW - 2 * MINUTE);
    orphan("a");
    lose();
    await dispatch(NOW);
    expect(swept(await reap(NOW + MINUTE))).toBe(true);
  });

  test("a census unavailable through both sweeps of a restart is still retried, and swept once more when it works", async () => {
    await sweptClean(NOW - 2 * MINUTE);
    orphan("a");
    t3.breaks("thread list");
    for (const minute of [0, 2, 4, 6]) expect((await reap(NOW + minute * MINUTE, { server: NOW })).skipped).toContain("not finished");
    t3.mends("thread list");
    expect(reaped(await reap(NOW + 8 * MINUTE, { server: NOW }))).toBe(1);
    orphan("a", { status: "interrupted" });
    expect(swept(await reap(NOW + 10 * MINUTE, { server: NOW }))).toBe(true);
    expect((await reap(NOW + 12 * MINUTE, { server: NOW })).skipped).toBe(quiet);
  });

  test("a sweep that stopped one orphan and left another reports the one and comes back for the other", async () => {
    await sweptClean(NOW - 30 * MINUTE);
    orphan("a");
    orphan("b", { stops: false });
    expect(reaped(await reap(NOW))).toBe(1);
    // T3 no longer lists the stopped one as live.
    orphan("a", { status: "interrupted" });
    orphan("b");
    expect(reaped(await reap(NOW + 2 * MINUTE))).toBe(1);
  });

  test("a genuinely empty sweep is finished: the next tick is quiet", async () => {
    await sweptClean(NOW - 30 * MINUTE);
    expect((await reap(NOW)).skipped).toBe("swept (backstop): nothing to stop");
    expect((await reap(NOW + 2 * MINUTE)).skipped).toBe(quiet);
  });

  test("a dispatch whose census settled everything asks for no sweep", async () => {
    await sweptClean(NOW - 2 * MINUTE);
    await dispatch(NOW);
    expect((await reap(NOW + MINUTE)).skipped).toBe(quiet);
  });
});

describe("a request for a sweep is not lost", () => {
  test("a usage-limit reset is followed by one more sweep even when its own settled everything", async () => {
    await sweptClean(NOW - 2 * MINUTE);
    await wake(NOW);
    expect(swept(await reap(NOW + MINUTE))).toBe(true);
    expect((await reap(NOW + 3 * MINUTE)).skipped).toBe(quiet);
  });

  test("made while a sweep was already running", async () => {
    await sweptClean(NOW - 30 * MINUTE);
    const before = { ...store };
    await wake(NOW);
    const asked = { ...store };
    store = { ...before };
    const overlapping = await reap(NOW);
    store = { ...before, ...asked, ...overlapping.stored };
    expect(swept(await reap(NOW + 2 * MINUTE))).toBe(true);
  });

  test("answered by a sweep that crashed", async () => {
    await sweptClean(NOW - 2 * MINUTE);
    await wake(NOW);
    expect((await reap(NOW + MINUTE, { crash: "live-implementers.ts" })).failed).toBeDefined();
    expect(swept(await reap(NOW + 3 * MINUTE))).toBe(true);
  });

  test("every sweep of an orphan nobody can stop is retried, and the first one that stops it ends the retries", async () => {
    await sweptClean(NOW - 30 * MINUTE);
    orphan("a", { stops: false });
    const seen = await ticks(NOW, NOW + 10 * MINUTE);
    expect(seen.every((s) => swept(s.run))).toBe(true);
    orphan("a");
    expect(reaped(await reap(NOW + 12 * MINUTE))).toBe(1);
    expect((await reap(NOW + 14 * MINUTE)).skipped).toBe(quiet);
  });
});
