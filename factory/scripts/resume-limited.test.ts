// A spent Claude usage limit pauses a run (its agent's two attempts both refused) until someone resumes it; tt-reap v3
// does, once the limit has reset. On 2026-12-13 five reviews paused on 2026-12-09 were still waiting. The real workflow
// and the real resume-limited.ts and usage-limit.ts run on a synthetic T3 (limit-world.ts).
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type FakeRun, type FakeThread, limitWorld, NOTICE, type LimitWorld, type T3Command, threadId } from "./limit-world";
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

  describe("a review the Copilot quota refused", () => {
    const REFUSED = Date.parse("2026-12-21T02:54:28Z");
    const NEW_YEAR = Date.parse("2027-01-01T00:00:00Z");
    const spent = (over: Partial<FakeThread> = {}) => {
      t3.thread({
        id: "q",
        at: REFUSED,
        title: "tt-review: review-1",
        provider: "opencode",
        model: "github-copilot/gpt-6.2-sol",
        error: "You have exceeded your monthly quota",
        messages: [{ role: "system", text: "brief" }],
        // T3 moved this on for a week after the refusal on #165.
        updatedAt: Date.parse("2027-01-02T00:00:00Z"),
        ...over,
      });
      t3.runs([paused("q", 165, { detail: "review-1: the agent's turn was cut short: failed: You have exceeded your monthly quota" })]);
    };

    test("goes on once the month is over, and not before", () => {
      spent();
      expect(resumedAt(NEW_YEAR - MINUTE)).toEqual([]);
      expect(resumedAt(NEW_YEAR + MINUTE)).toEqual(["run-q"]);
    });

    test("waits for the next month when it is refused again after the reset", () => {
      spent({ endedAt: NEW_YEAR + MINUTE });
      expect(resumedAt(NEW_YEAR + 2 * MINUTE)).toEqual([]);
    });

    test.each<[string, Partial<FakeThread>]>([
      ["another failure", { error: "boom" }],
      ["another provider's quota", { model: "opencode/deepseek-free" }],
      ["a refusal T3 has no time for", { endedAt: null }],
    ])("%s stays paused", (_name, over) => {
      spent(over);
      expect(resumedAt(NEW_YEAR + MINUTE)).toEqual([]);
    });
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

  test.each(["workflow list", "workflow show", "thread show", "workflow resume", "gh pr view"] as const)(
    "a failing `%s` resumes nothing and does not fail the sweep",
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

/**
 * The spellings of one pull request's URL a run's subject can hold: `tt-rereview` keeps whatever URL it was started
 * with. Each names the pull request for `gh` (checked against GitHub on 2026-12-13).
 */
const ALIASES: [string, (number: number) => string][] = [
  ["as GitHub prints it", (n) => pr(n)],
  ["in lower case", (n) => pr(n).toLowerCase()],
  ["with the owner and repository in upper case", (n) => `https://github.com/XSCYTHE/TRAININGTRACKER/pull/${n}`],
  ["with a trailing slash", (n) => `${pr(n)}/`],
  ["with a query", (n) => `${pr(n)}?notification_referrer_id=1`],
  ["with a fragment", (n) => `${pr(n)}#issuecomment-1`],
  ["of its files tab", (n) => `${pr(n)}/files`],
  ["of its commits tab", (n) => `${pr(n)}/commits`],
  ["of its checks tab", (n) => `${pr(n)}/checks`],
  ["of one commit, with a query", (n) => `${pr(n)}/commits/241d42d?diff=split`],
  ["over http", (n) => pr(n).replace("https:", "http:")],
  ["on www", (n) => pr(n).replace("github.com", "www.github.com")],
  ["with a leading zero", (n) => `https://github.com/XScythe/trainingtracker/pull/0${n}`],
  ["with the port", (n) => pr(n).replace("github.com", "github.com:443")],
  ["with a percent-encoded owner", (n) => pr(n).replace("XScythe", "XScyth%65")],
  ["with a user", (n) => pr(n).replace("//", "//bot@")],
  ["with another pull request in its query", (n) => `${pr(n)}?back=/pull/1`],
  ["of its diff", (n) => `${pr(n)}.diff`],
];
/** Every alias at once, each on a pull request of its own, so one call of the script judges them all. */
const perAlias = <T>(make: (alias: (number: number) => string, number: number) => T) =>
  ALIASES.map(([, alias], at) => make(alias, 200 + at));
const onPr = (number: number, url: string, over: Partial<FakeRun> = {}) =>
  paused("a", number, { runId: `run-${number}`, subject: { url }, ...over });
const peer = (status: string, number: number, url: string): FakeRun => ({
  runId: `peer-${number}`,
  workflow: "tt-rereview",
  status,
  subject: { url },
});

describe("resume-limited, one pull request under any URL", () => {
  beforeEach(() => void refused("a"));

  test("resumes a run under every alias of an open pull request", () => {
    t3.runs(perAlias((alias, n) => onPr(n, alias(n))));
    expect(resumedAt(AFTER)).toEqual(perAlias((_alias, n) => `run-${n}`));
  });

  test.each(["MERGED", "CLOSED"] as const)("leaves a run under every alias of a %s pull request", (state) => {
    perAlias((_alias, n) => t3.pullRequest(n, state));
    t3.runs(perAlias((alias, n) => onPr(n, alias(n))));
    expect(resumedAt(AFTER)).toEqual([]);
  });

  test.each(["running", "waiting"])("leaves a run while a %s run holds its pull request under another alias", (status) => {
    t3.runs(perAlias((alias, n) => [onPr(n, pr(n)), peer(status, n, alias(n))]).flat());
    expect(resumedAt(AFTER)).toEqual([]);
    t3.runs(perAlias((alias, n) => [onPr(n, alias(n)), peer(status, n, pr(n))]).flat());
    expect(resumedAt(AFTER)).toEqual([]);
  });

  test("resumes one of two paused runs on one pull request, whichever of them carries the alias", () => {
    const newest = perAlias((_alias, n) => `run-${n}`);
    const older = (n: number, url: string) => onPr(n, url, { runId: `older-${n}` });
    t3.runs(perAlias((alias, n) => [onPr(n, pr(n)), older(n, alias(n))]).flat());
    expect(resumedAt(AFTER)).toEqual(newest);
    t3.runs(perAlias((alias, n) => [onPr(n, alias(n)), older(n, pr(n))]).flat());
    expect(resumedAt(AFTER)).toEqual(newest);
  });

  // `gh` takes these for branch names, but the workflow reads the number from them, so a run under one may be at work.
  test.each([
    ["a doubled slash", "https://github.com/XScythe/trainingtracker//pull/135"],
    ["no scheme", "github.com/XScythe/trainingtracker/pull/135"],
  ])("leaves a run while another holds its pull request under a URL with %s", (_what, url) => {
    t3.runs([paused("a", 135), peer("running", 135, url)]);
    expect(resumedAt(AFTER)).toEqual([]);
  });

  test("does not take a longer pull request number for this one", () => {
    t3.runs([paused("a", 135), peer("running", 1350, pr(1350)), peer("waiting", 13, `${pr(13)}/files`)]);
    expect(resumedAt(AFTER)).toEqual(["run-a"]);
  });

  const unverified: [string, Partial<FakeRun>][] = [
    ["a triage run, on its issue", { workflow: "tt-triage", subject: { url: "https://github.com/XScythe/trainingtracker/issues/135" } }],
    ["a nightly run, on no subject", { workflow: "tt-nightly", subject: undefined }],
    ["an empty subject", { subject: { url: "" } }],
    ["the repository", { subject: { url: "https://github.com/XScythe/trainingtracker" } }],
    ["a bare number", { subject: { url: "135" } }],
    [
      "an issue link that only mentions a pull request",
      { subject: { url: "https://github.com/XScythe/trainingtracker/issues/5#/pull/135" } },
    ],
    ["a URL without its scheme", { subject: { url: "github.com/XScythe/trainingtracker/pull/135" } }],
  ];
  test.each(unverified)("leaves %s paused: no verified pull request", (_what, over) => {
    t3.runs([paused("a", 135, over)]);
    expect(resumedAt(AFTER)).toEqual([]);
  });
});

describe("tt-reap", () => {
  const answers = (call: Call) => {
    const ran = script(call);
    if (ran?.name === "live-implementers.ts") return JSON.stringify({ reaped: [], settled: true });
    if (ran?.name === "usage-limit.ts") return JSON.stringify({ until: null, settled: true });
    if (ran?.name === "end-closed-reviews.ts") return JSON.stringify({ ended: [] });
    if (ran?.name === "resume-limited.ts") return t3.resume(AFTER).out;
    return undefined;
  };
  const sweep = (store: World["store"] = {}) => {
    refused("a");
    t3.runs([paused("a", 135)]);
    const clock = JSON.stringify({ now: AFTER, serverStart: AFTER - 60 * MINUTE });
    return runWorkflow("tt-reap", 4, {}, { journal: { clock }, store, respond: answers });
  };

  test("is the reap that ticks", async () => {
    expect(await triggeredVersions("tt-reap")).toEqual([4]);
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

  // The stored limit is what an earlier sweep managed to save; the scan is what this one read. Either one holds.
  const unsaved: [string, T3Command[], World["store"]][] = [
    ["could not be saved", ["workflow store set"], {}],
    ["could not be saved over an expired one", ["workflow store set"], { "tt/limited-until": AFTER - MINUTE }],
    ["could neither be compared nor saved", ["workflow store list", "workflow store set"], {}],
    ["was saved where this run does not see it", [], {}],
  ];
  test.each(unsaved)("resumes nothing when the limit this sweep found %s", async (_why, broken, store) => {
    refused("a");
    t3.runs([paused("a", 135)]);
    // A second agent has just been refused: a new limit, in force until 1:50pm.
    t3.thread({ id: "c", at: AFTER - MINUTE, title: "tt-review: review-1" });
    for (const command of broken) t3.breaks(command);
    const clock = JSON.stringify({ now: AFTER, serverStart: AFTER - 60 * MINUTE });
    const run = await runWorkflow(
      "tt-reap",
      4,
      {},
      {
        journal: { clock },
        store,
        respond: (call) => {
          const ran = script(call);
          return ran?.name === "usage-limit.ts" ? t3.record(AFTER, ...ran.args).out : answers(call);
        },
      },
    );
    // It did find one: it asked to be woken at the reset.
    expect(run.starts.filter((start) => start.key?.startsWith("limit-reset/"))).toHaveLength(1);
    expect(scriptCalls(run.calls, "resume-limited.ts")).toEqual([]);
    expect(t3.resumed()).toEqual([]);
  });

  test("holds an unsaved weekly limit at every tick until it resets, then resumes", async () => {
    refused("a");
    refused("c", {
      at: AFTER - MINUTE,
      title: "tt-review: review-1",
      text: "You've hit your weekly limit · resets Dec 20, 4am (Europe/Berlin)",
    });
    t3.runs([paused("a", 135)]);
    t3.breaks("workflow store set");
    let store: World["store"] = {};
    const tick = async (now: number) => {
      const run = await runWorkflow(
        "tt-reap",
        4,
        {},
        {
          journal: { clock: JSON.stringify({ now, serverStart: AFTER - 60 * MINUTE }) },
          store,
          respond: (call) => {
            const ran = script(call);
            if (ran?.name === "usage-limit.ts") return t3.record(now, ...ran.args).out;
            return ran?.name === "resume-limited.ts" ? t3.resume(now).out : answers(call);
          },
        },
      );
      store = { ...store, ...run.stored };
      return run;
    };
    // The scan stays unsettled while it cannot save, so each tick sweeps again and finds the same limit.
    for (const later of [0, 2, 60]) await tick(AFTER + later * MINUTE);
    expect(t3.resumed()).toEqual([]);
    await tick(Date.parse("2026-12-20T03:01:00Z"));
    expect(t3.resumed()).toEqual(["run-a"]);
  });
});

// On 2026-12-14 Claude answered no agent from 01:24 to 02:43 UTC: #131's re-review spent both risk attempts on turns
// that "timed out while starting up" and stayed paused until 08:40.
describe("resume-limited, a silent stall", () => {
  const ENDED = Date.parse("2026-12-14T01:48:39Z");
  const ANSWERED = Date.parse("2026-12-14T02:43:51Z");
  const SWEEP = ANSWERED + MINUTE;
  const TIMED_OUT = "Claude timed out while starting up. Retry the turn; if it keeps failing, check Claude and the server logs.";
  const RISK = "risk-1: the agent's turn was cut short: failed";
  const stalled = (id: string, over: Partial<FakeThread> = {}) =>
    t3.thread({
      id,
      at: ENDED,
      title: "tt-rereview: risk-1",
      error: TIMED_OUT,
      messages: [{ role: "user", text: "You are the **risk agent** of the TrainingTracker factory." }],
      ...over,
    });
  /** Another agent's thread, on `provider`, answered at `at`. */
  const answer = (at: number, provider = "claudeAgent") =>
    t3.thread({ id: "w", at, status: "completed", provider, error: null, title: "tt-review: review-1", text: "The diff reads well." });
  const run = (id: string, over: Partial<FakeRun> = {}) => paused(id, 131, { workflow: "tt-rereview", detail: RISK, pauses: 1, ...over });

  test("resumes the run once Claude has answered a turn since", () => {
    stalled("s");
    answer(ANSWERED);
    t3.runs([run("s")]);
    expect(resumedAt(SWEEP)).toEqual(["run-s"]);
  });

  test("resumes on an answer in a person's thread too", () => {
    stalled("s");
    t3.thread({ id: "p", at: ANSWERED, status: "completed", createdBy: "user", title: "Chat", error: null, text: "Done." });
    t3.runs([run("s")]);
    expect(resumedAt(SWEEP)).toEqual(["run-s"]);
  });

  const left: [string, () => FakeRun[]][] = [
    ["while Claude has answered nothing since", () => (stalled("s"), answer(ENDED - MINUTE), [run("s")])],
    ["while only another provider has answered since", () => (stalled("s"), answer(ANSWERED, "opencode"), [run("s")])],
    ["that has paused three times", () => (stalled("s"), answer(ANSWERED), [run("s", { pauses: 3 })])],
    [
      "whose agent answered and then failed",
      () => (stalled("s", { messages: [{ role: "assistant", text: "Reading the diff." }] }), answer(ANSWERED), [run("s")]),
    ],
    [
      "whose agent T3 says a limit refused, with no notice to date",
      () => (stalled("s", { error: "Claude API rate limit reached. Try again later." }), answer(ANSWERED), [run("s")]),
    ],
    ["whose stalled thread is not a factory agent's", () => (stalled("s", { createdBy: "user" }), answer(ANSWERED), [run("s")])],
    ["whose stalled thread ran on another provider", () => (stalled("s", { provider: "opencode" }), answer(ANSWERED), [run("s")])],
    ["of a merged pull request", () => (stalled("s"), answer(ANSWERED), t3.pullRequest(131, "MERGED"), [run("s")])],
  ];
  test.each(left)("leaves a run %s", (_what, runs) => {
    t3.runs(runs());
    expect(resumedAt(SWEEP)).toEqual([]);
  });

  // T3 stores what the CLI says in place of an answer as an assistant message too. A person's thread is not held back
  // by the usage-limit scan, so only this rule keeps a refusal there from reading as recovery.
  const NOTICES: [string, string][] = [
    ["a 5-hour limit", NOTICE],
    ["a dated weekly limit", WEEKLY],
    ["a dated session limit", "You've hit your session limit · resets Dec 14, 7am (Europe/Berlin)"],
    ["a limit with no reset", "You've hit your usage limit"],
    ["a curly-apostrophe limit", "You\u2019ve hit your 5-hour limit · resets 7am (Europe/Berlin)"],
    ["a lost-connection", "API Error: Connection lost mid-response. The response above may be incomplete."],
    ["an overloaded-API", 'API Error: 529 {"type":"error","error":{"type":"overloaded_error"}}'],
    ["a signed-out", "Not logged in · Please run /login"],
    ["a spent-balance", "Credit balance is too low"],
    ["an unforeseen", "Claude is taking a break."],
  ];
  const THREADS: [string, Partial<FakeThread>][] = [
    ["a person's", { createdBy: "user", title: "Chat" }],
    ["a workflow's", { title: "tt-review: review-1" }],
  ];
  /** A thread, other than the stalled one, that said `messages`, by default at `ANSWERED`, and then failed. */
  const later = (over: Partial<FakeThread>, messages: NonNullable<FakeThread["messages"]>) =>
    t3.thread({ id: "w", at: ANSWERED, error: "Claude API rate limit reached. Try again later.", messages, ...over });

  test.each(NOTICES.flatMap(([what, text]) => THREADS.map(([whose, over]) => [what, whose, text, over] as const)))(
    "leaves a run when all Claude said since is %s notice in %s thread",
    (_what, _whose, text, over) => {
      stalled("s");
      later(over, [{ role: "assistant", text, byProvider: true }]);
      t3.runs([run("s")]);
      expect(resumedAt(SWEEP)).toEqual([]);
    },
  );

  test("leaves a run on a person's 5-hour refusal, though the limit scan is clear", () => {
    stalled("s");
    t3.thread({ id: "p", at: ANSWERED, createdBy: "user", title: "Chat", text: NOTICE });
    t3.runs([run("s")]);
    expect(t3.record(SWEEP)).toMatchObject({ until: null, settled: true });
    expect(resumedAt(SWEEP)).toEqual([]);
  });

  const REPLY = { role: "assistant", text: "Reading the diff.", byProvider: false } as const;
  const REFUSAL = { role: "assistant", text: NOTICE, byProvider: true } as const;
  const replied: [string, Partial<FakeThread>, NonNullable<FakeThread["messages"]>][] = [
    ["after a refusal", {}, [{ ...REFUSAL, at: ANSWERED - MINUTE }, REPLY]],
    ["before a refusal that failed the turn", {}, [REPLY, { ...REFUSAL, at: ANSWERED + 1000 }]],
    ["in a turn that was then interrupted", { status: "interrupted", error: null }, [REPLY]],
    ["that quotes a notice", { status: "completed", error: null }, [{ ...REPLY, text: NOTICE }]],
  ];
  test.each(THREADS.flatMap(([whose, over]) => replied.map(([what, how, messages]) => [what, whose, over, how, messages] as const)))(
    "resumes on a genuine reply %s in %s thread",
    (_what, _whose, over, how, messages) => {
      stalled("s");
      later({ ...over, ...how }, messages);
      t3.runs([run("s")]);
      expect(resumedAt(SWEEP)).toEqual(["run-s"]);
    },
  );

  test("without T3's database it resumes nothing, and resumes once the database is back", () => {
    stalled("s");
    answer(ANSWERED);
    t3.runs([run("s")]);
    t3.loseDatabase();
    const { out, err } = t3.resume(SWEEP);
    expect(JSON.parse(out)).toEqual({ resumed: [] });
    expect(err).toContain("silent-stall: cannot read");
    t3.findDatabase();
    expect(resumedAt(SWEEP)).toEqual(["run-s"]);
  });
});
