// The factory reacts to events instead of polling: tt-reap v2 sweeps only after a T3 restart or at its 30-minute
// backstop and stays off the workflows page otherwise, a usage limit wakes the factory at its reset, and an ending
// implement run asks for the next dispatch. Driven on the scripted runtime with the real workflow file.
import { describe, expect, test } from "bun:test";
import { type Call, runWorkflow, script, scriptCalls, triggeredVersions } from "./workflow-harness";

const MINUTE = 60_000;
const NOW = Date.parse("2026-12-07T12:00:00Z");
const SERVER = NOW - 3 * 60 * MINUTE;
const clock = (serverStart = SERVER, now = NOW) => JSON.stringify({ now, serverStart });
const state = (fields: Partial<{ serverStart: number; sweptAt: number; pending: number }> = {}) => ({
  "tt/reap": { serverStart: SERVER, sweptAt: NOW - 5 * MINUTE, pending: 0, ...fields },
});
const respond =
  (census: { reaped?: string[] } = {}, until: number | null = null) =>
  (call: Call) => {
    const name = script(call)?.name;
    if (name === "live-implementers.ts") return JSON.stringify({ live: 0, unrepresented: 0, reaped: census.reaped ?? [], unstopped: [] });
    if (name === "usage-limit.ts") return JSON.stringify({ until });
    return undefined;
  };
const reap = (world: Parameters<typeof runWorkflow>[3]) => runWorkflow("tt-reap", 2, {}, world);

describe("tt-reap v2", () => {
  test("a tick with the same server and a recent sweep runs nothing and ends skipped", async () => {
    const run = await reap({ journal: { clock: clock() }, store: state(), respond: respond() });
    expect(run.skipped).toBe("nothing to reap");
    expect(run.calls).toEqual([]);
    expect(run.stored).toEqual({});
  });

  test("a T3 restart (new server start) sweeps on that tick and the next, then goes quiet", async () => {
    const restarted = SERVER + 20 * MINUTE;
    const first = await reap({ journal: { clock: clock(restarted) }, store: state(), respond: respond() });
    expect(scriptCalls(first.calls, "live-implementers.ts")).toHaveLength(1);
    expect(first.skipped).toBe("swept (T3 restarted): nothing to stop");
    expect(first.stored["tt/reap"]).toEqual({ serverStart: restarted, sweptAt: NOW, pending: 1 });

    const second = await reap({
      journal: { clock: clock(restarted, NOW + 2 * MINUTE) },
      store: { "tt/reap": first.stored["tt/reap"] },
      respond: respond(),
    });
    expect(second.skipped).toBe("swept (after a T3 restart): nothing to stop");
    expect(second.stored["tt/reap"]).toMatchObject({ pending: 0 });

    const third = await reap({ journal: { clock: clock(restarted, NOW + 4 * MINUTE) }, store: { "tt/reap": second.stored["tt/reap"] } });
    expect(third.skipped).toBe("nothing to reap");
    expect(third.calls).toEqual([]);
  });

  test("uptime jitter under the tolerance is not a restart", async () => {
    const run = await reap({ journal: { clock: clock(SERVER + 3_000) }, store: state() });
    expect(run.skipped).toBe("nothing to reap");
  });

  test("30 minutes after the last sweep the backstop sweeps", async () => {
    const run = await reap({ journal: { clock: clock() }, store: state({ sweptAt: NOW - 30 * MINUTE }), respond: respond() });
    expect(scriptCalls(run.calls, "live-implementers.ts")).toHaveLength(1);
    expect(run.skipped).toBe("swept (backstop): nothing to stop");
  });

  test("the first tick ever sweeps", async () => {
    const run = await reap({ journal: { clock: clock() }, store: {}, respond: respond() });
    expect(scriptCalls(run.calls, "live-implementers.ts")).toHaveLength(1);
  });

  test("a sweep that stopped orphans stays on the page", async () => {
    const run = await reap({ journal: { clock: clock(SERVER + MINUTE * 9) }, store: state(), respond: respond({ reaped: ["t1", "t2"] }) });
    expect(run.skipped).toBeUndefined();
    expect(run.result).toMatchObject({ why: "T3 restarted", reaped: 2 });
  });

  test("a usage limit found by the sweep wakes the factory at its reset, once per reset", async () => {
    const until = NOW + 90 * MINUTE;
    const run = await reap({ journal: { clock: clock(SERVER + 20 * MINUTE) }, store: state(), respond: respond({}, until) });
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
    expect(await triggeredVersions("tt-reap")).toEqual([2]);
    expect(await triggeredVersions("tt-wake")).toEqual([]);
  });
});
