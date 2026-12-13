// A spent Claude usage limit pauses a run (its agent's two attempts both refused) until someone resumes it; tt-reap v3
// does, once the limit has reset. On 2026-12-13 five reviews paused on 2026-12-09 were still waiting. The real workflow
// and the real resume-limited.ts and usage-limit.ts run on a synthetic T3 (limit-world.ts).
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type FakeRun, type FakeThread, limitWorld, type LimitWorld, threadId } from "./limit-world";
import { type Call, runWorkflow, script, scriptCalls, triggeredVersions, type World } from "./workflow-harness";

setDefaultTimeout(120_000); // the scripts run as their own processes

const MINUTE = 60_000;
const STRUCK = Date.parse("2026-12-09T01:46:00Z");
const RESET = Date.parse("2026-12-13T03:00:00Z"); // 4am in Berlin
const AFTER = RESET + MINUTE;
const WEEKLY = "You've hit your weekly limit · resets Dec 13, 4am (Europe/Berlin)";
const CUT_SHORT = "rework-1: the agent's turn was cut short: failed";
const pr = (number: number) => `https://github.com/XScythe/trainingtracker/pull/${number}`;

let t3: LimitWorld;
beforeEach(() => {
  t3 = limitWorld();
});
afterEach(() => t3.dispose());

/** What `workflow show` prints of a run whose last agent step ran on thread `id`. */
const steps = (id: string, status = "failed") =>
  JSON.stringify({
    steps: [
      { name: "review-1", kind: "agent", status: "completed", threadId: threadId("z") },
      { name: "rework-1", kind: "agent", status, threadId: threadId(id) },
    ],
  });
/** A review of pull request `number`, paused when its rework on thread `id` was refused. */
const paused = (id: string, number: number, over: Partial<FakeRun> = {}): FakeRun => ({
  runId: `run-${id}`,
  workflow: "tt-review",
  status: "paused",
  detail: CUT_SHORT,
  subject: { url: pr(number) },
  show: steps(id),
  ...over,
});
const refused = (id: string, over: Partial<FakeThread> = {}) =>
  t3.thread({ id, at: STRUCK, title: "tt-review: rework-1", text: WEEKLY, ...over });
const resumedAt = (now: number) => {
  const { out } = t3.resume(now);
  return (JSON.parse(out) as { resumed: string[] }).resumed;
};

describe("resume-limited", () => {
  test("resumes every run the limit paused, once it has reset", () => {
    refused("a");
    refused("b", { title: "tt-rereview: rework-1" });
    t3.runs([paused("a", 135), paused("b", 132, { workflow: "tt-rereview" })]);
    expect(resumedAt(AFTER)).toEqual(["run-a", "run-b"]);
    expect(t3.resumed()).toEqual(["run-a", "run-b"]);
  });

  test("waits for the reset", () => {
    refused("a");
    t3.runs([paused("a", 135)]);
    expect(resumedAt(RESET - MINUTE)).toEqual([]);
    expect(t3.resumed()).toEqual([]);
  });

  const left: [string, () => FakeRun[]][] = [
    ["whose agent failed for another reason", () => (refused("a", { error: "boom", text: "tests red" }), [paused("a", 135)])],
    ["whose agent only quoted the notice", () => (refused("a", { text: `The log said: ${WEEKLY}` }), [paused("a", 135)])],
    [
      "paused on a step that is not an agent's turn",
      () => (refused("a"), [paused("a", 135, { detail: "do-merge-2: Could not merge the pull request" })]),
    ],
    [
      "whose agent could not be started, its step still naming the earlier thread",
      () => (refused("a"), [paused("a", 135, { detail: "rework-1: the agent could not be started: no space" })]),
    ],
    ["with no failed agent step", () => (refused("a"), [paused("a", 135, { show: steps("a", "completed") })])],
    ["that is not the factory's", () => (refused("a"), [paused("a", 135, { workflow: "my-review" })])],
    ["of a merged pull request", () => (refused("a"), t3.pullRequest(135, "MERGED"), [paused("a", 135)])],
    ["of a closed pull request", () => (refused("a"), t3.pullRequest(135, "CLOSED"), [paused("a", 135)])],
    [
      "whose pull request another run is already working on",
      () => (refused("a"), [paused("a", 135), { runId: "r2", workflow: "tt-rereview", status: "waiting", subject: { url: pr(135) } }]),
    ],
  ];
  test.each(left)("leaves a run %s", (_what, runs) => {
    t3.runs(runs());
    expect(resumedAt(AFTER)).toEqual([]);
  });

  test("resumes one of two paused runs on the same pull request, the newest", () => {
    refused("a");
    refused("b");
    t3.runs([paused("b", 135), paused("a", 135)]); // `workflow list` is newest first
    expect(resumedAt(AFTER)).toEqual(["run-b"]);
  });

  test.each(["workflow list", "workflow show", "thread show", "workflow resume"] as const)(
    "a failing `t3 %s` resumes nothing and does not fail the sweep",
    (command) => {
      refused("a");
      t3.runs([paused("a", 135)]);
      t3.breaks(command);
      expect(resumedAt(AFTER)).toEqual([]);
      t3.mends(command);
      expect(resumedAt(AFTER)).toEqual(["run-a"]);
    },
  );
});

describe("tt-reap v3", () => {
  const answers = (call: Call) => {
    const ran = script(call);
    if (ran?.name === "live-implementers.ts") return JSON.stringify({ reaped: [], settled: true });
    if (ran?.name === "usage-limit.ts") return JSON.stringify({ until: null, settled: true });
    if (ran?.name === "resume-limited.ts") return t3.resume(AFTER).out;
    return undefined;
  };
  const sweep = (store: World["store"] = {}) => {
    refused("a");
    t3.runs([paused("a", 135)]);
    const clock = JSON.stringify({ now: AFTER, serverStart: AFTER - 60 * MINUTE });
    return runWorkflow("tt-reap", 3, {}, { journal: { clock }, store, respond: answers });
  };

  test("is the reap that ticks", async () => {
    expect(await triggeredVersions("tt-reap")).toEqual([3]);
  });

  test("a sweep resumes the run and stays on the page", async () => {
    const run = await sweep();
    expect(t3.resumed()).toEqual(["run-a"]);
    expect(run.skipped).toBeUndefined();
    expect(run.result).toMatchObject({ reaped: 0, resumed: ["run-a"] });
  });

  test.each([
    ["the factory is paused", { "tt/paused": true }],
    // A weekly limit still in force would refuse a run whose 5-hour limit has reset.
    ["a later limit is in force", { "tt/limited-until": Date.now() + 60 * MINUTE }],
  ])("resumes nothing while %s", async (_why, store) => {
    const run = await sweep(store);
    expect(scriptCalls(run.calls, "resume-limited.ts")).toEqual([]);
    expect(run.skipped).toContain("nothing to stop");
  });
});
