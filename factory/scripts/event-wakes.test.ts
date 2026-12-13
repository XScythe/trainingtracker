// The factory reacts to events instead of polling: tt-reap (v2 on) sweeps only after a T3 restart or at its 30-minute
// backstop and stays off the workflows page otherwise, a usage limit wakes the factory at its reset, and an ending
// implement run asks for the next dispatch. Driven on the scripted runtime with the real workflow file.
import { describe, expect, test } from "bun:test";
import { type Call, runWorkflow, script, scriptCalls, triggeredVersions } from "./workflow-harness";

const MINUTE = 60_000;
const NOW = Date.parse("2026-12-07T12:00:00Z");
const SERVER = NOW - 3 * 60 * MINUTE;
const clock = (serverStart = SERVER, now = NOW) => JSON.stringify({ now, serverStart });
const respond =
  (census: { reaped?: string[] } = {}, until: number | null = null) =>
  (call: Call) => {
    const name = script(call)?.name;
    if (name === "live-implementers.ts")
      return JSON.stringify({ live: 0, unrepresented: 0, reaped: census.reaped ?? [], unstopped: [], deferred: [], settled: true });
    if (name === "usage-limit.ts") return JSON.stringify({ until, settled: true });
    if (name === "resume-limited.ts") return JSON.stringify({ resumed: [] });
    return undefined;
  };
/** One reaper over successive ticks. Its store is carried from tick to tick as it is, and no test reads it. */
const reaper = () => {
  let store: Record<string, unknown> = {};
  return async (now: number, serverStart = SERVER, answers = respond()) => {
    const run = await runWorkflow("tt-reap", 3, {}, { journal: { clock: clock(serverStart, now) }, store, respond: answers });
    store = { ...store, ...run.stored };
    return run;
  };
};
/** A reaper with nothing pending whose last sweep was at NOW, on the server `SERVER`. */
const sweptAtNow = async () => {
  const tick = reaper();
  await tick(NOW - 2 * MINUTE);
  await tick(NOW);
  return tick;
};
const sweeps = (run: Awaited<ReturnType<typeof runWorkflow>>) => scriptCalls(run.calls, "live-implementers.ts").length;

describe("tt-reap", () => {
  test("a tick with the same server and a recent sweep runs nothing and ends skipped", async () => {
    const tick = await sweptAtNow();
    const run = await tick(NOW + 2 * MINUTE);
    expect(run.skipped).toBe("nothing to reap");
    expect(run.calls).toEqual([]);
    expect(run.stored).toEqual({});
  });

  test("the first tick ever sweeps, and so does the next, then it goes quiet", async () => {
    const tick = reaper();
    expect(sweeps(await tick(NOW))).toBe(1);
    expect(sweeps(await tick(NOW + 2 * MINUTE))).toBe(1);
    expect((await tick(NOW + 4 * MINUTE)).skipped).toBe("nothing to reap");
  });

  test.each([
    ["a later start", SERVER + 20 * MINUTE],
    ["an earlier start (the host clock moved back)", SERVER - 20 * MINUTE],
    ["a start just past the tolerance", SERVER + 11_000],
  ])("a T3 restart (%s) sweeps on that tick and the next, then goes quiet", async (_what, restarted) => {
    const tick = await sweptAtNow();
    expect((await tick(NOW + 2 * MINUTE, restarted)).skipped).toBe("swept (T3 restarted): nothing to stop");
    expect((await tick(NOW + 4 * MINUTE, restarted)).skipped).toBe("swept (follow-up): nothing to stop");
    const third = await tick(NOW + 6 * MINUTE, restarted);
    expect(third.skipped).toBe("nothing to reap");
    expect(third.calls).toEqual([]);
  });

  test.each([3_000, -3_000, 9_000])("uptime jitter of %i ms under the tolerance is not a restart", async (jitter) => {
    const tick = await sweptAtNow();
    expect((await tick(NOW + 2 * MINUTE, SERVER + jitter)).skipped).toBe("nothing to reap");
  });

  test("30 minutes after the last sweep the backstop sweeps, however many quiet ticks came between", async () => {
    const tick = await sweptAtNow();
    for (let minute = 2; minute < 30; minute += 2) expect((await tick(NOW + minute * MINUTE)).skipped).toBe("nothing to reap");
    expect((await tick(NOW + 30 * MINUTE - 1)).skipped).toBe("nothing to reap");
    expect((await tick(NOW + 30 * MINUTE)).skipped).toBe("swept (backstop): nothing to stop");
    expect((await tick(NOW + 32 * MINUTE)).skipped).toBe("nothing to reap");
    expect(sweeps(await tick(NOW + 60 * MINUTE))).toBe(1);
  });

  test("a sweep that stopped orphans stays on the page", async () => {
    const tick = await sweptAtNow();
    const run = await tick(NOW + 2 * MINUTE, SERVER + 9 * MINUTE, respond({ reaped: ["t1", "t2"] }));
    expect(run.skipped).toBeUndefined();
    expect(run.result).toMatchObject({ why: "T3 restarted", reaped: 2 });
  });

  test("a usage limit found by the sweep wakes the factory at its reset, once per reset", async () => {
    const until = NOW + 90 * MINUTE;
    const tick = await sweptAtNow();
    const run = await tick(NOW + 2 * MINUTE, SERVER + 20 * MINUTE, respond({}, until));
    expect(run.starts).toEqual([
      { workflow: "tt-wake", key: `limit-reset/${until}`, payload: { until: until + MINUTE, reason: "usage limit reset", sweep: true } },
    ]);
  });
});

describe("tt-wake", () => {
  test("waits out the time, sweeps, dispatches and stays visible for a usage-limit reset", async () => {
    const until = NOW + 61 * MINUTE;
    const run = await runWorkflow(
      "tt-wake",
      1,
      { until, reason: "usage limit reset", sweep: true },
      { journal: { now: NOW }, respond: respond() },
    );
    expect(run.waits).toEqual([{ name: "until", timeout: "61 minutes" }]);
    expect(scriptCalls(run.calls, "live-implementers.ts")).toHaveLength(1);
    expect(run.starts).toEqual([
      { workflow: "tt-dispatch", key: `wake/${until}/usage limit reset`, payload: { scheduledAt: expect.any(String) } },
    ]);
    expect(run.skipped).toBeUndefined();
  });

  test("after an implement run it only dispatches, and ends skipped", async () => {
    const run = await runWorkflow(
      "tt-wake",
      1,
      { until: NOW - 1, reason: "implement #74 opened a PR", sweep: false },
      { journal: { now: NOW } },
    );
    expect(run.waits).toEqual([]);
    expect(run.calls).toEqual([]);
    expect(run.starts.map((s) => s.workflow)).toEqual(["tt-dispatch"]);
    expect(run.skipped).toMatch(/^dispatch run-1 started$/);
  });
});

describe("tt-implement v4", () => {
  const ticket = { number: 74, url: "u74", title: "t" };
  const implement = (attempt: unknown, respondTo: (call: Call) => string | undefined = () => undefined) =>
    runWorkflow("tt-implement", 4, ticket, { attempt, respond: respondTo });

  test("a run that opened a PR asks for a dispatch a minute later", async () => {
    const run = await implement({ outcome: "succeeded", value: { branch: "factory/issue-74-x", title: "t", body: "b" } }, (call) => {
      if (call.command === "git" && call.args[0] === "ls-remote") return "abc\trefs/heads/factory/issue-74-x";
      if (call.command === "gh" && call.args[0] === "pr" && call.args[1] === "list") return "https://github.com/o/r/pull/9";
      return undefined;
    });
    expect(run.failed).toBeUndefined();
    expect(run.result).toEqual({ prUrl: "https://github.com/o/r/pull/9" });
    expect(run.starts).toHaveLength(1);
    expect(run.starts[0]).toMatchObject({ workflow: "tt-wake", payload: { reason: "implement #74 opened a PR", sweep: false } });
    expect(run.starts[0].key).toMatch(/^after-implement\/74\/\d+$/);
  });

  test("a failed run frees its slot too", async () => {
    const run = await implement({ outcome: "failed", reason: "tests red" });
    expect(run.stopped).toBe("implementer failed: tests red");
    expect(run.starts.map((s) => (s.payload as { reason: string }).reason)).toEqual(["implement #74 failed"]);
  });

  test("a usage limit wakes the factory at the reset instead of dispatching now", async () => {
    const until = NOW + 2 * 60 * MINUTE;
    const run = await implement({ outcome: "failed", reason: "cut short", thread: { threadId: "th1" } }, (call) =>
      script(call)?.name === "usage-limit.ts" ? JSON.stringify({ until }) : undefined,
    );
    expect(run.stopped).toMatch(/^usage limit until /);
    expect(run.starts).toEqual([
      { workflow: "tt-wake", key: `limit-reset/${until}`, payload: { until: until + MINUTE, reason: "usage limit reset", sweep: true } },
    ]);
  });

  test("v3 asks for nothing", async () => {
    const run = await runWorkflow("tt-implement", 3, ticket, { attempt: { outcome: "failed", reason: "tests red" } });
    expect(run.starts).toEqual([]);
  });
});

describe("triggers", () => {
  test("only the newest dispatch and reap have timers", async () => {
    expect(await triggeredVersions("tt-dispatch")).toEqual([6]);
    expect(await triggeredVersions("tt-reap")).toEqual([3]);
    expect(await triggeredVersions("tt-wake")).toEqual([]);
  });
});
