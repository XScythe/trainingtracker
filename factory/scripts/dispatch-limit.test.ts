// A spent Claude usage limit pauses dispatch (tt-dispatch v5) and is recorded by tt-reap, driven through the workflow's
// public interface on a scripted T3 (workflow-harness.ts): what the run does on the outside, never how it is stepped.
import { describe, expect, test } from "bun:test";
import { readConfig } from "./lib";
import { type Call, lines, runWorkflow, scriptCalls, versionsOf, type World } from "./workflow-harness";

const LIMITED = "tt/limited-until";
const hours = (n: number) => Date.now() + n * 3_600_000;

/** Commands as the real scripts answer them: an idle host with two tickets ready. */
const idle = (call: Call): string | undefined => {
  const name = lines([call])[0]?.split(" ")[0];
  if (name === "live-implementers.ts") return JSON.stringify({ live: 0, unrepresented: 0, reaped: [], unstopped: [] });
  if (name === "ready-tickets.ts") return JSON.stringify([1, 2].map((n) => ({ number: n, url: `https://x/issues/${n}`, title: "t" })));
  if (name === "usage-limit.ts") return JSON.stringify({ until: null });
  return undefined;
};
// A pinned cap of two, so the tests hold whatever factory.json says today.
const config = readConfig();
const journal = {
  config: JSON.stringify({ ...config, throttle: { ...config.throttle, dispatchEnabled: true, maxParallelImplementations: 2 } }),
};
const dispatch = (version: number, store: World["store"]) => runWorkflow("tt-dispatch", version, {}, { store, respond: idle, journal });
const scripts = (calls: readonly Call[]) => lines(calls).filter((l) => /\.ts( |$)/.test(l.split(" ")[0] ?? ""));

describe.each([5, 6])("tt-dispatch v%i at a usage limit", (v) => {
  test("is v6 or the version before it (v6 changes the trigger and asks for a sweep, not the limit gate)", async () => {
    expect((await versionsOf("tt-dispatch")).slice(0, 2)).toEqual([6, 5]);
  });

  test("a limit still in force skips dispatch and does no census or ticket I/O at all", async () => {
    const until = hours(2);
    const run = await dispatch(v, { [LIMITED]: until });
    expect(run.skipped).toBe(`Claude usage limit until ${new Date(until).toISOString()}`);
    expect(run.started).toEqual([]);
    expect(run.calls).toEqual([]);
  });

  test.each([
    ["no limit recorded", undefined],
    ["a limit that has reset", Date.now() - 1],
    ["a limit that reset hours ago", hours(-5)],
    ["a zero left by an earlier clear", 0],
  ])("%s lets dispatch run: the census is read and the tickets started", async (_label, value) => {
    const store = value === undefined ? {} : { [LIMITED]: value };
    const run = await dispatch(v, store);
    expect(run.skipped).toBeUndefined();
    expect(scripts(run.calls)).toEqual(["live-implementers.ts", "ready-tickets.ts"]);
    expect(run.started).toHaveLength(2);
  });

  test("the recorded limit is read each tick, so a reset resumes dispatch without anyone clearing it", async () => {
    const store = { [LIMITED]: hours(1) };
    expect((await dispatch(v, store)).skipped).toContain("Claude usage limit until");
    store[LIMITED] = Date.now() - 1;
    expect((await dispatch(v, store)).started).toHaveLength(2);
  });

  test("a paused factory says so before it says anything about a limit", async () => {
    const run = await dispatch(v, { "tt/paused": true, [LIMITED]: hours(2) });
    expect(run.skipped).toBe("factory paused");
  });

  test("the older version that is still registered starts tickets whatever is recorded, as it always did", async () => {
    const run = await dispatch(4, { [LIMITED]: hours(2) });
    expect(run.skipped).toBeUndefined();
    expect(run.started).toHaveLength(2);
  });
});

describe("tt-reap", () => {
  test("every tick sweeps orphaned threads, then records any limit from every recent failed thread, paused or not", async () => {
    for (const store of [{}, { "tt/paused": true }, { [LIMITED]: hours(2) }]) {
      const run = await runWorkflow("tt-reap", 1, {}, { store, respond: idle });
      expect(scripts(run.calls)).toEqual(["live-implementers.ts", "usage-limit.ts --record"]);
      expect(run.result).toEqual({ reaped: 0, limitedUntil: null });
    }
  });
  test("reports the limit the script found", async () => {
    const until = hours(3);
    const run = await runWorkflow(
      "tt-reap",
      1,
      {},
      {
        respond: (call) =>
          scriptCalls([call], "usage-limit.ts").length > 0
            ? JSON.stringify({ until })
            : scriptCalls([call], "live-implementers.ts").length > 0
              ? JSON.stringify({ reaped: ["workflow:x"] })
              : undefined,
      },
    );
    expect(run.result).toEqual({ reaped: 1, limitedUntil: until });
  });
});
