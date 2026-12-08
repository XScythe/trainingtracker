// Drives tt-implement through the workflow's public interface on a scripted T3 (workflow-harness.ts): the commands it
// runs, the brief it gives the agent and how the run ends. v3 ends a run by the implementer's own outcome and thread;
// v2 keeps the behaviour its journaled runs were made with.
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type FakeThread, limitWorld, type LimitWorld, NOTICE, threadId } from "./limit-world";
import { lines, runWorkflow, scriptCalls, versionsOf, type World } from "./workflow-harness";

setDefaultTimeout(60_000); // the recorder runs as its own process, which a loaded host makes slow

const TICKET = { number: 74, url: "https://github.com/o/r/issues/74", title: "t" };
const OWN = threadId("a");
const FAILED_AT = Date.now() - 5 * 60_000;
const IN_TWO_HOURS = Math.floor(Date.now() / 60_000) * 60_000 + 2 * 3_600_000;
/** A notice in UTC naming a reset two hours from now. */
const AHEAD = (() => {
  const d = new Date(IN_TWO_HOURS);
  const clock = `${d.getUTCHours() % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")}${d.getUTCHours() < 12 ? "am" : "pm"}`;
  return `You've hit your 5-hour limit · resets ${clock} (UTC)`;
})();

/** The synthetic T3 the real usage-limit.ts reads when the workflow runs it. */
let t3: LimitWorld;
beforeEach(() => {
  t3 = limitWorld();
});
afterEach(() => t3.dispose());

const failed = (thread: string | null = OWN) => ({
  outcome: "failed" as const,
  reason: "the agent's turn was cut short: failed",
  ...(thread ? { thread: { threadId: thread } } : {}),
});
const handoff = (branch: string | null) => ({ outcome: "done" as const, value: { branch, title: "t", body: "b", summary: "s" } });

const world = (over: World & { labels?: string[]; onRemote?: string[] }): World => ({
  ...over,
  respond: (call) => {
    if (call.command === "git" && call.args[0] === "ls-remote")
      return (over.onRemote ?? [])
        .filter((b) => `refs/heads/${b}` === call.args.at(-1))
        .map((b) => `abc\trefs/heads/${b}`)
        .join("\n");
    if (call.command === "gh" && call.args[0] === "issue" && call.args[1] === "view") return JSON.stringify(over.labels ?? []);
    if (call.command === "gh" && call.args[0] === "pr" && call.args[1] === "list") return "";
    if (call.command === "gh" && call.args[0] === "pr" && call.args[1] === "create") return "https://github.com/o/r/pull/1";
    const limit = scriptCalls([call], "usage-limit.ts")[0];
    return limit ? t3.record(Date.now(), ...limit.args).out : over.respond?.(call);
  },
});

const FAILURE = "implementer failed: the agent's turn was cut short: failed";
const own = (over: Partial<FakeThread> = {}): FakeThread => ({ id: "a", at: FAILED_AT, text: AHEAD, ...over });
const killed = own({ text: "My pkill matched its own shell.", error: "Claude Code process terminated by signal SIGKILL." });
const other = (over: Partial<FakeThread> = {}): FakeThread => ({ id: "b", at: FAILED_AT, text: AHEAD, ...over });

describe("tt-implement v3: a failed implementer, with the real recorder reading T3", () => {
  test("its own attempt hit a usage limit: the run stops as a limit and the factory pause is recorded", async () => {
    t3.thread(own());
    const run = await runWorkflow("tt-implement", 3, TICKET, world({ attempt: failed() }));
    expect(run.stopped).toBe(`usage limit until ${new Date(IN_TWO_HOURS).toISOString()}`);
    expect(t3.stored()).toBe(IN_TWO_HOURS);
  });

  // Whatever else T3 holds, an attempt that did not itself hit a limit stays this ticket's failure.
  const elsewhere: [string, FakeThread[]][] = [
    ["the other implementation hit a limit", [killed, other()]],
    ["a rework hit a limit", [killed, other({ title: "tt-review: rework-1" })]],
    ["a review hit a limit", [killed, other({ title: "tt-review: review-1" })]],
    ["a completed thread ends in a notice", [killed, other({ status: "completed", error: null })]],
    ["a cancelled thread ends in a notice", [killed, other({ status: "cancelled" })]],
    ["an idle thread ends in a notice", [killed, other({ status: "idle", error: null })]],
    ["a non-Claude reviewer ran out", [killed, other({ provider: "opencode", error: "Free usage limit reached." })]],
    ["its own last words quote a notice", [own({ text: `The fixture reads "${NOTICE}"`, error: "terminated by signal SIGKILL." })]],
    ["its own thread completed", [own({ status: "completed", error: null })]],
    ["its own thread was cancelled", [own({ status: "cancelled" })]],
    ["its own thread is idle", [own({ status: "idle", error: null })]],
    ["its own provider is not Claude", [own({ provider: "codex" })]],
    ["T3 does not know the attempt's thread", [other()]],
  ];
  test.each(elsewhere)("%s: the failure stays the implementer's and nothing is recorded for it", async (_name, threads) => {
    for (const thread of threads) t3.thread(thread);
    const run = await runWorkflow("tt-implement", 3, TICKET, world({ attempt: failed() }));
    expect(run.stopped).toBe(FAILURE);
    expect(t3.sets()).toEqual([]);
  });
  test("with no thread of its own (the agent never started) there is no limit to read and the script is not run", async () => {
    t3.thread(other());
    const run = await runWorkflow("tt-implement", 3, TICKET, world({ attempt: failed(null) }));
    expect(run.stopped).toBe(FAILURE);
    expect(scriptCalls(run.calls, "usage-limit.ts")).toEqual([]);
  });
  test("releases the ticket for the next run on every failed end", async () => {
    t3.thread(own());
    for (const attempt of [failed(), failed(null), handoff(null)]) {
      const run = await runWorkflow("tt-implement", 3, TICKET, world({ attempt }));
      expect(lines(run.calls)).toContain(`gh issue edit ${TICKET.url} --remove-assignee @me`);
    }
  });
});

describe("tt-implement v3: branch: null", () => {
  test("without the agent's ready-for-human label it is unfinished work, not an escalation", async () => {
    const run = await runWorkflow("tt-implement", 3, TICKET, world({ attempt: handoff(null), labels: ["ready-for-agent"] }));
    expect(run.stopped).toBe("implementer failed: unfinished handoff");
  });
  test("with ready-for-human it is an escalation", async () => {
    const run = await runWorkflow("tt-implement", 3, TICKET, world({ attempt: handoff(null), labels: ["ready-for-human"] }));
    expect(run.stopped).toBe("escalated to a human");
  });
  test("neither asks the usage-limit script anything: only a failed attempt can have hit a limit", async () => {
    const run = await runWorkflow("tt-implement", 3, TICKET, world({ attempt: handoff(null) }));
    expect(scriptCalls(run.calls, "usage-limit.ts")).toEqual([]);
  });
});

describe("tt-implement v3: a handoff opens the draft PR from the branch on origin", () => {
  test("the pushed branch becomes a draft PR", async () => {
    const run = await runWorkflow(
      "tt-implement",
      3,
      TICKET,
      world({ attempt: handoff("factory/issue-74-x"), onRemote: ["factory/issue-74-x"] }),
    );
    expect(run.result).toEqual({ prUrl: "https://github.com/o/r/pull/1" });
    const create = run.calls.find((c) => c.command === "gh" && c.args[1] === "create")!;
    expect(create.args).toEqual(expect.arrayContaining(["--draft", "--head", "factory/issue-74-x", "--base", "main"]));
    expect(scriptCalls(run.calls, "usage-limit.ts")).toEqual([]);
  });
  test("a branch that is only local (pushed under another name, or not at all) is refused before any PR is made", async () => {
    const run = await runWorkflow(
      "tt-implement",
      3,
      TICKET,
      world({ attempt: handoff("factory/issue-74-x"), onRemote: ["t3/other-name"] }),
    );
    expect(run.failed).toMatch(/factory\/issue-74-x is not on origin/);
    expect(run.calls.some((c) => c.command === "gh" && c.args[0] === "pr")).toBe(false);
  });
  test("a PR already open for the branch is returned, never a second one", async () => {
    const base = world({ attempt: handoff("factory/issue-74-x"), onRemote: ["factory/issue-74-x"] });
    const run = await runWorkflow("tt-implement", 3, TICKET, {
      ...base,
      respond: (call) => (call.command === "gh" && call.args[1] === "list" ? "https://github.com/o/r/pull/9" : base.respond?.(call)),
    });
    expect(run.result).toEqual({ prUrl: "https://github.com/o/r/pull/9" });
    expect(run.calls.some((c) => c.command === "gh" && c.args[1] === "create")).toBe(false);
  });
});

describe("the implementer's brief", () => {
  const briefWith = async (onRemote: string[]) =>
    (await runWorkflow("tt-implement", 3, TICKET, world({ attempt: handoff(null), onRemote }))).briefs;

  test("is complete: every placeholder is filled with this ticket's", async () => {
    const [brief] = await briefWith([]);
    expect(brief).not.toMatch(/\{\{\w+\}\}/);
    expect(brief).toContain(TICKET.url);
    expect(brief).toMatch(/bun \S+\/factory\/scripts\/wip-branch\.ts resume 74\b/);
    expect(brief).toContain("factory/issue-74-");
  });
  test("is the same whatever origin holds, so a retried step (which reuses it) cannot act on a stale branch", async () => {
    const none = await briefWith([]);
    const pushed = await briefWith(["factory/issue-74-x"]);
    const moved = await briefWith(["factory/issue-74-y", "factory/issue-74-x"]);
    expect(none).toHaveLength(1);
    expect(pushed).toEqual(none);
    expect(moved).toEqual(none);
  });
  test("is built before the agent runs without looking at origin: the only command before it is the claim", async () => {
    const run = await runWorkflow("tt-implement", 3, TICKET, world({ attempt: handoff(null), onRemote: ["factory/issue-74-x"] }));
    expect(lines(run.calls)[0]).toBe(`gh issue edit ${TICKET.url} --add-assignee @me`);
    expect(run.calls.some((c) => c.command === "git" && c.args[0] === "ls-remote")).toBe(false);
  });
});

describe("tt-implement v2 keeps the behaviour its journaled runs were made with", () => {
  test("is still registered next to v3", async () => {
    expect(await versionsOf("tt-implement")).toEqual([4, 3, 2, 1]);
  });
  test("a failure is the implementer's whatever any thread says, and branch: null is an escalation", async () => {
    t3.thread(own());
    const hit = await runWorkflow("tt-implement", 2, TICKET, world({ attempt: failed() }));
    expect(hit.stopped).toBe("implementer failed: the agent's turn was cut short: failed");
    const nothing = await runWorkflow("tt-implement", 2, TICKET, world({ attempt: handoff(null), labels: ["ready-for-agent"] }));
    expect(nothing.stopped).toBe("escalated to a human");
    // The same commands as before v3: the claim, the release, and no usage-limit script or label lookup.
    expect(lines(hit.calls)).toEqual([
      `gh issue edit ${TICKET.url} --add-assignee @me`,
      `gh issue edit ${TICKET.url} --remove-assignee @me`,
    ]);
    expect(lines(nothing.calls)).toEqual(lines(hit.calls));
  });
  test("a handoff opens its PR without asking origin whether the branch is there, as before", async () => {
    const run = await runWorkflow("tt-implement", 2, TICKET, world({ attempt: handoff("factory/issue-74-x"), onRemote: [] }));
    expect(run.result).toEqual({ prUrl: "https://github.com/o/r/pull/1" });
    expect(run.calls.some((c) => c.command === "git")).toBe(false);
    expect(lines(run.calls).map((l) => l.split(" ").slice(0, 3).join(" "))).toEqual(["gh issue edit", "gh pr list", "gh pr create"]);
  });
});

// T3 replays an interrupted run's journal against the code now registered. These journals hold what tt-implement v2
// on main recorded; a v2 that asked for anything more would have to run a command, which the replay would show.
describe("tt-implement v2 replays a journal main's v2 wrote", () => {
  const spec = {
    brief: "journaled brief",
    instance: "claudeAgent",
    model: "m",
    runtimeMode: "full-access",
    workspace: "worktree",
    timeout: "3 hours",
  };
  const journal = { claim: "", "load-implementer": spec, release: "", "open-pr": "https://github.com/o/r/pull/7" };
  test.each([
    ["a failed implementer", failed(), { stopped: FAILURE }],
    ["an escalation", handoff(null), { stopped: "escalated to a human" }],
    ["a handoff", handoff("factory/issue-74-x"), { result: { prUrl: "https://github.com/o/r/pull/7" } }],
  ])("%s ends as before, with the journaled brief and no new command", async (_name, attempt, end) => {
    const run = await runWorkflow("tt-implement", 2, TICKET, world({ attempt, journal }));
    expect(run).toMatchObject(end);
    expect(run.briefs).toEqual(["journaled brief"]);
    expect(run.calls).toEqual([]);
  });
});
