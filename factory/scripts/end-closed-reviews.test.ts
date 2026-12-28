// A review waits while the factory is paused, for an answer or for a usage limit. On 2026-12-28 57 of them waited on
// pull requests merged by hand long before. The real tt-reap and end-closed-reviews.ts run on a synthetic T3 (limit-world.ts).
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type FakeRun, limitWorld, type LimitWorld, type T3Command } from "./limit-world";
import { runWorkflow, script, type World } from "./workflow-harness";

setDefaultTimeout(120_000); // the scripts run as their own processes

const MINUTE = 60_000;
const NOW = Date.parse("2026-12-28T22:00:00Z");
const LONG_AGO = NOW - 60 * MINUTE;

let t3: LimitWorld;
beforeEach(() => {
  t3 = limitWorld();
});
afterEach(() => t3.dispose());

const review = (number: number, over: Partial<FakeRun> = {}): FakeRun => ({
  runId: `run-${number}`,
  workflow: "tt-review",
  status: "waiting",
  detail: "resume-12",
  subject: { url: `https://github.com/XScythe/trainingtracker/pull/${number}` },
  ...over,
});
const ended = (now = NOW) => (JSON.parse(t3.endClosed(now).out) as { ended: string[] }).ended;

describe("end-closed-reviews", () => {
  test("ends the waiting and paused reviews of merged and closed pull requests", () => {
    t3.runs([review(1), review(2, { workflow: "tt-rereview" }), review(3, { status: "paused" }), review(4)]);
    t3.pullRequest(1, "MERGED", LONG_AGO);
    t3.pullRequest(2, "CLOSED", LONG_AGO);
    t3.pullRequest(3, "MERGED", LONG_AGO);
    expect(ended()).toEqual(["run-1", "run-2", "run-3"]);
    expect(t3.cancelled()).toEqual(["run-1", "run-2", "run-3"]);
  });

  test("gives a pull request that has just closed ten minutes", () => {
    t3.runs([review(1)]);
    t3.pullRequest(1, "MERGED", NOW);
    expect(ended(NOW + 9 * MINUTE)).toEqual([]);
    expect(ended(NOW + 10 * MINUTE)).toEqual(["run-1"]);
  });

  test.each<[string, Partial<FakeRun>]>([
    ["is running: it may be deploying its own merge", { status: "running" }],
    ["is not a review", { workflow: "tt-triage" }],
    ["is not the factory's", { workflow: "my-review" }],
    ["is about an issue", { subject: { url: "https://github.com/XScythe/trainingtracker/issues/1" } }],
    ["names no pull request", { subject: { url: "" } }],
  ])("leaves a run that %s", (_why, over) => {
    t3.runs([review(1, over)]);
    t3.pullRequest(1, "MERGED", LONG_AGO);
    expect(ended()).toEqual([]);
    expect(t3.cancelled()).toEqual([]);
  });

  test.each<T3Command | "gh pr view">(["workflow list", "workflow cancel", "gh pr view"])(
    "leaves the run to the next sweep when `%s` fails",
    (command) => {
      t3.runs([review(1)]);
      t3.pullRequest(1, "MERGED", LONG_AGO);
      t3.breaks(command);
      expect(ended()).toEqual([]);
      t3.mends(command);
      expect(ended()).toEqual(["run-1"]);
    },
  );
});

describe("tt-reap", () => {
  const sweep = (store: World["store"]) =>
    runWorkflow(
      "tt-reap",
      4,
      {},
      {
        journal: { clock: JSON.stringify({ now: NOW, serverStart: LONG_AGO }) },
        store,
        respond: (call) => {
          const name = script(call)?.name;
          if (name === "live-implementers.ts") return JSON.stringify({ reaped: [], settled: true });
          if (name === "usage-limit.ts") return JSON.stringify({ until: null, settled: true });
          if (name === "end-closed-reviews.ts") return t3.endClosed(NOW).out;
          if (name === "resume-limited.ts") return JSON.stringify({ resumed: [] });
          return undefined;
        },
      },
    );

  test.each([true, false])("ends them and stays on the page, with the factory paused: %s", async (paused) => {
    t3.runs([review(1), review(2)]);
    t3.pullRequest(1, "MERGED", LONG_AGO);
    const run = await sweep({ "tt/paused": paused });
    expect(t3.cancelled()).toEqual(["run-1"]);
    expect(run.result).toMatchObject({ ended: ["run-1"] });
  });
});
