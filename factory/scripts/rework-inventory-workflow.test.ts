// Drives the newest tt-review and tt-rereview on a scripted fake T3 runtime, from the first review to the merge question,
// and checks what the rework inventory does to the people and agents downstream: the briefs the rework, the inventory
// retry, the CI rework and every reviewer round are given, the commands the checker is run with, and what the merge
// question says. The agent briefs are the real files, rendered by the workflow's own loader, and every agent reply is
// decoded with Effect's own Schema against the `returns` the workflow asked for, as T3 does.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Schema } from "effect";
import { factoryDir, readConfig } from "./lib";
import { answeringCommands, type Call } from "./workflow-harness";
import { CHANGED, KEPT, MOVED_AND_CHANGED } from "./pr-edit-cases";
import { prRepo, type PrStates } from "./pr-repo";

const WORKFLOW_FILE = join(factoryDir, "workflows", "trainingtracker-factory.ts");
const ROOT = join(factoryDir, "..");
const CHECKER = join(ROOT, "factory", "scripts", "rework-inventory.ts");
const PR_URL = "https://github.com/XScythe/trainingtracker/pull/1";

type Body = (payload: { url: string; title: string }) => Eff;
type Registered = { name: string; version: number; body: Body };
/** Each registered version's run-wide concurrency, by "name@version" (absent: none). */
const concurrencyOf = new Map<string, number | undefined>();

// A minimal stand-in for Effect that may be asynchronous: `yield*` hands the value to the driver, which awaits it.
class Eff {
  constructor(readonly run: () => unknown) {}
  pipe(...fns: ((e: Eff) => Eff)[]): Eff {
    return fns.reduce<Eff>((e, f) => f(e), this);
  }
  *[Symbol.iterator](): Generator<Eff, unknown, unknown> {
    return yield this;
  }
}
const drive = async (gen: Generator<unknown, unknown, unknown>) => {
  let next = gen.next();
  while (!next.done) next = gen.next(await (next.value as Eff).run());
  return next.value;
};
const inert = new Eff(() => {
  throw new Error("the fake runtime does not run this step's own effect");
});
const anything: unknown = new Proxy(function () {}, {
  get: (_target, key) => (key === Symbol.toPrimitive ? () => "stub" : key === "pipe" ? () => inert : anything),
  apply: () => anything,
});
const some = (value: unknown) => ({ isSome: true, value });

type Check = { ok: boolean; problems?: string[]; head?: string };
type Dispute = { finding: string; why: string; ifAccepted: string; ifFixed: string };
type Outcome = { outcome: "fixed" | "disputed"; notes?: string; disputes?: Dispute[]; commentUrl?: string };
type Scenario = {
  size?: { light: boolean; reason?: string };
  /** Review verdicts by round; a round past the list passes. */
  verdicts?: ("fail" | "pass")[];
  findings?: string[];
  /** The head GitHub reports before each review round. */
  heads?: string[];
  /** What rework-inventory.ts prints, per call in order. */
  checks?: Check[];
  rework?: Outcome[];
  /** What the rework a human insisted on returns. */
  insisted?: Outcome;
  retry?: Outcome;
  maxRounds?: number;
  answers?: Record<string, { choice: string; reason?: string }>;
  failingChecksOnce?: boolean;
  /** What each risk agent answers, in order; past the list, low. */
  risk?: ("low" | "medium" | "high")[];
  /** The conflict checks (`<tag>-mergeable`) that find the PR conflicting with main. */
  conflicting?: string[];
  /** The PR diff's patch id each pass reads (v14); past the list, the same id. */
  diffIds?: string[];
  /** What pr-edits.ts prints each pass (v15+); past the list, the same edits. */
  edits?: { base: string; head: string; same: boolean }[];
  /** A real PR in Git: the commands that tell one head's edits from another's run in it, and the next push moves it on. */
  pr?: ReturnType<typeof prRepo>;
};
type Event = {
  kind: "step" | "agent" | "ask";
  name: string;
  brief?: string;
  title?: string;
  echoed?: string;
  choices?: string[];
  data?: Record<string, unknown>;
};

class World {
  events: Event[] = [];
  /** The review-pool place held now ("pool/limit"), or "" outside every pool. */
  holding = "";
  /** For each agent started, question asked and CI wait, the pool place it happened in; no step names. */
  places: { what: "agent" | "question" | "checks"; held: string }[] = [];
  /** The commands of the steps that write to the PR. */
  commands: Call[] = [];
  checkCalls = 0;
  riskCalls = 0;
  ciFailed = false;
  constructor(readonly scenario: Scenario) {}
  find(name: string) {
    return this.events.find((e) => e.name === name);
  }
  brief(name: string): string {
    const event = this.find(name);
    if (!event?.brief) throw new Error(`no agent ${name} ran: ${this.events.map((e) => e.name).join(", ")}`);
    return event.brief;
  }
  has = (name: string) => this.events.some((e) => e.name === name);
  /** The PR comments the workflow posted itself. */
  get comments() {
    return this.commands
      .filter((c) => c.command === "gh" && c.args[0] === "pr" && c.args[1] === "comment")
      .map((c) => ({ pr: c.args[2], body: c.args[c.args.indexOf("--body") + 1] }));
  }
  /** Who was handed work, in order: the role each agent's brief opens with. */
  get handoffs() {
    return this.events.filter((e) => e.kind === "agent").map((e) => /\*\*([a-z -]+) agent\*\*/.exec(e.brief!)![1]);
  }
  /** The one escalation question about a dispute. */
  get disputeQuestion() {
    return this.events.find((e) => e.kind === "ask" && e.name.startsWith("disputed-"))!;
  }
  get checks() {
    return this.events.filter((e) => e.name.startsWith("inventory-check-"));
  }
  /** The risk each merge question named, in the order they were asked. */
  get askedRisks() {
    return this.events.filter((e) => e.kind === "ask" && e.name.startsWith("ask-merge-")).map((e) => e.data!.risk);
  }
  get mergeQuestion() {
    return this.events.find((e) => e.kind === "ask" && e.name.startsWith("ask-merge-"))!.title!;
  }
}
let world: World;

const spec = { brief: "b", instance: "i", model: "m", runtimeMode: "full-access", workspace: "worktree", timeout: "1 hour" };
const BASE = readConfig();
const FINDINGS = ["finding A in file a.ts", "finding B in file b.ts"];
const headOf = (round: number) => String(round).repeat(40);

const stepResult = async (name: string, effect: Eff): Promise<unknown> => {
  const { scenario } = world;
  if (name.startsWith("load-")) {
    const loaded = effect.run() as { brief: string };
    world.events.push({ kind: "step", name, brief: loaded.brief });
    return loaded;
  }
  if (name.startsWith("inventory-check-")) {
    // The real effect: `bun` is `echo` here, so the output is the command line the checker would have been given.
    const echoed = String(await effect.run());
    world.events.push({ kind: "step", name, echoed });
    const answer = scenario.checks?.[world.checkCalls++] ?? { ok: true };
    return JSON.stringify({ problems: [], head: headOf(2), ...answer });
  }
  world.events.push({ kind: "step", name });
  if (name === "config") {
    return JSON.stringify({
      ...BASE,
      throttle: { ...BASE.throttle, maxReviewRounds: scenario.maxRounds ?? BASE.throttle.maxReviewRounds },
    });
  }
  if (name === "pr-size") return JSON.stringify(scenario.size ?? { light: false });
  if (name.startsWith("inventory-key-")) return `key${name.replace(/\D/g, "")}`;
  if (name.startsWith("reviewed-head-")) return scenario.heads?.[Number(/\d+/.exec(name)![0]) - 1] ?? headOf(Number(/\d+/.exec(name)![0]));
  if (name.startsWith("body-check-")) return JSON.stringify({ ok: true, problems: [] });
  if (name.startsWith("paused-")) return false;
  if (name.endsWith("-conflict-brief")) return spec;
  if (name.endsWith("-mergeable")) return scenario.conflicting?.includes(name) ? "CONFLICTING" : "MERGEABLE";
  if (scenario.pr && (name.startsWith("diff-id-") || name.startsWith("pr-edits-"))) {
    return answeringCommands(scenario.pr.run, () => effect.run());
  }
  if (name.startsWith("pr-edits-")) {
    return JSON.stringify(scenario.edits?.[Number(/\d+/.exec(name)![0]) - 1] ?? { base: "base", head: "head", same: true });
  }
  if (name.startsWith("diff-id-")) return `${scenario.diffIds?.[Number(/\d+/.exec(name)![0]) - 1] ?? "same"}\n`;
  if (name.startsWith("checklist-")) return JSON.stringify({ eligible: false, changedLines: 2, deletedFiles: 0, guardProblems: [] });
  if (name.startsWith("list-failing-")) return "check: https://example.com";
  if (/^(do-merge|auto-merge)-\d+$/.test(name)) return undefined;
  if (/^(ruling|dispute-hold-label|insisted-dispute-label)-\d+$/.test(name)) {
    return answeringCommands(
      (call) => {
        world.commands.push(call);
        return "ok";
      },
      () => effect.run(),
    );
  }
  if (name.startsWith("feedback-comment-")) return undefined;
  if (name.startsWith("kept-merge-answer-")) return undefined;
  if (["to-draft", "make-draft", "unescalate", "mark-ready", "sync-and-deploy", "dispatch-next"].includes(name)) return "ok";
  throw new Error(`unexpected step ${name}`);
};

type AgentOptions = { brief?: string; returns?: unknown };

/** What the agent answers, decoded as T3 decodes it: a reply the workflow's schema refuses fails the run. */
const answer = (options: AgentOptions, reply: unknown) => ({
  value: Schema.decodeUnknownSync(options.returns as Schema.Decoder<unknown>)(reply, { onExcessProperty: "error" }),
});

const agentResult = (name: string, options: AgentOptions): unknown => {
  const { scenario } = world;
  world.events.push({ kind: "agent", name, brief: options.brief });
  world.places.push({ what: "agent", held: world.holding });
  const round = Number(/\d+/.exec(name)?.[0]);
  if (/^review-\d+$/.test(name)) {
    const verdict = scenario.verdicts?.[round - 1] ?? "pass";
    return answer(options, { verdict, findings: verdict === "fail" ? (scenario.findings ?? FINDINGS) : [] });
  }
  if (/^rework-\d+$/.test(name)) return answer(options, { notes: "", ...(scenario.rework?.[round - 1] ?? { outcome: "fixed" }) });
  if (name.startsWith("inventory-fix-")) return answer(options, { notes: "", ...(scenario.retry ?? { outcome: "fixed" }) });
  if (/^risk-\d+$/.test(name)) return answer(options, { level: scenario.risk?.[world.riskCalls++] ?? "low" });
  if (name.endsWith("-conflict-fix") || name.startsWith("feedback-rework-")) {
    scenario.pr?.advance();
    return answer(options, { outcome: "fixed", notes: "" });
  }
  if (name.startsWith("insisted-rework-")) return answer(options, { notes: "", ...(scenario.insisted ?? { outcome: "fixed" }) });
  if (name.startsWith("check-fix-")) {
    world.ciFailed = false;
    return answer(options, { outcome: "fixed", notes: "" });
  }
  throw new Error(`unexpected agent ${name}`);
};

const askResult = (name: string, options: { title: string; choices?: string[]; data?: Record<string, unknown> }) => {
  world.events.push({ kind: "ask", name, title: options.title, choices: options.choices, data: options.data });
  world.places.push({ what: "question", held: world.holding });
  return some(world.scenario.answers?.[name] ?? { choice: "merge" });
};
const waitResult = (name: string) => {
  world.events.push({ kind: "step", name });
  world.places.push({ what: "checks", held: world.holding });
  const failing = world.scenario.failingChecksOnce === true && name === "await-checks-1";
  if (failing) world.ciFailed = true;
  return some({ state: "open", checks: failing ? "failing" : "passing" });
};

const T3Fake = {
  workflow: (name: string, options: { version: number; concurrency?: number }, body: Body) => {
    loading.push({ name, version: options.version, body });
    concurrencyOf.set(`${name}@${options.version}`, options.concurrency);
    return { name, version: options.version };
  },
  step: (name: string, _options: unknown, effect: Eff) => new Eff(() => stepResult(name, effect)),
  agent: Object.assign((name: string, options: AgentOptions) => new Eff(() => agentResult(name, options)), {
    try: (name: string, options: AgentOptions) => new Eff(() => agentResult(name, options)),
  }),
  ask: (name: string, options: { title: string; choices?: string[]; data?: Record<string, unknown> }) =>
    new Eff(() => askResult(name, options)),
  sleep: () => new Eff(() => undefined),
  // A place in a pool, held while the effect runs: `enter` names the pool and its size.
  within: (pool: string, options: { limit: number }, effect: Eff) =>
    new Eff(async () => {
      world.holding = `${pool}/${options.limit}`;
      try {
        return await effect.run();
      } finally {
        world.holding = "";
      }
    }),
  pullRequests: new Proxy(
    { wait: (name: string) => new Eff(() => waitResult(name)) },
    { get: (target, key) => (key in target ? target[key as "wait"] : anything) },
  ),
  stop: (reason: string) =>
    new Eff(() => {
      throw new Error(`stopped: ${reason}`);
    }),
  skip: (reason: string) =>
    new Eff(() => {
      throw new Error(`skipped: ${reason}`);
    }),
  title: () => new Eff(() => undefined),
  subject: () => new Eff(() => undefined),
  tags: () => new Eff(() => undefined),
  store: { entry: () => ({ get: inert, set: () => inert }) },
};
const EffectFake = {
  gen: (f: () => Generator<unknown, unknown, unknown>) => new Eff(() => drive(f())),
  fn:
    (f: (...args: unknown[]) => Generator<unknown, unknown, unknown>) =>
    (...args: unknown[]) =>
      new Eff(() => drive(f(...args))),
  map: (fn: (value: unknown) => unknown) => (e: Eff) => new Eff(async () => fn(await e.run())),
  // Both run for real: the brief loader reads the agent files, and a script step's command is `echo` (see BUN_BIN).
  try: (options: { try: () => unknown }) => new Eff(() => options.try()),
  tryPromise: (options: { try: () => unknown }) => new Eff(() => options.try()),
};
const OptionFake = new Proxy(
  {
    isNone: (o: { isSome?: boolean }) => o?.isSome !== true,
    isSome: (o: { isSome?: boolean }) => o?.isSome === true,
    getOrElse: (o: { isSome?: boolean; value?: unknown }, orElse: () => unknown) => (o?.isSome === true ? o.value : orElse()),
  },
  { get: (target, key) => (key in target ? target[key as keyof typeof target] : anything) },
);

function installFakes(): () => void {
  const globals = globalThis as Record<string, unknown>;
  const names = ["T3", "Effect", "Schema", "Option", "Duration", "Schedule"];
  const saved = names.map((name) => [name, globals[name]] as const);
  globals.T3 = new Proxy(T3Fake, { get: (target, key) => (key in target ? target[key as keyof typeof T3Fake] : anything) });
  globals.Effect = EffectFake;
  globals.Option = OptionFake;
  globals.Schema = Schema;
  for (const name of ["Duration", "Schedule"]) globals[name] = anything;
  return () => {
    for (const [name, value] of saved) globals[name] = value;
  };
}

let loading: Registered[] = [];
const restoreLoad = installFakes();
const savedEnv = { TT_PROJECT: process.env.TT_PROJECT, BUN_BIN: process.env.BUN_BIN };
// The workflow reads both when it loads: its checkout is this one, and its `bun` prints the arguments it was given.
process.env.TT_PROJECT = ROOT;
process.env.BUN_BIN = "/bin/echo";
try {
  await import(`${WORKFLOW_FILE}?inventory=${Date.now()}`);
} finally {
  restoreLoad();
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}
const registered = loading.filter((w) => w.name === "tt-review" || w.name === "tt-rereview");
const newest = (name: string) => registered.filter((w) => w.name === name).sort((a, b) => b.version - a.version)[0];
const version = (name: string, v: number) => registered.find((w) => w.name === name && w.version === v)!;

async function runWorkflow(workflow: Registered, scenario: Scenario): Promise<World> {
  world = new World(scenario);
  const restore = installFakes();
  try {
    await drive(workflow.body({ url: PR_URL, title: "t" })[Symbol.iterator]());
  } finally {
    restore();
  }
  return world;
}

const NAMES = ["tt-review", "tt-rereview"];
const keyOf = (rework: string) => /key=(\w+)/.exec(rework)![1];
/** The lines of a brief's numbered findings list: "1. …", "2. …" (the brief's own numbered steps start "1. Check out"). */
const findingLines = (section: string) => section.split("\n").filter((l) => /^\d+\. finding /.test(l));
const incomplete = (problems: string[] = ["no PR comment starting `<!-- factory:rework round=1 key=key1 head=<sha> -->`"]): Check => ({
  ok: false,
  problems,
});
const FAIL_THEN_PASS: Scenario = { verdicts: ["fail", "pass"] };

describe.each(NAMES)("%s: a rework that answered fixed", (name) => {
  test("is told the exact command that checks it, bound to this round of this run, and the checker is run with it", async () => {
    const w = await runWorkflow(newest(name), { ...FAIL_THEN_PASS, heads: [headOf(1), headOf(2)] });
    const rework = w.brief("rework-1");
    const key = keyOf(rework);
    expect(rework).toContain(`<!-- factory:rework round=1 key=${key} head=<full 40-character SHA of the commit you pushed> -->`);
    expect(rework).toContain(`bun ${CHECKER} 1 1 2 ${key}`);
    expect(w.checks.map((c) => c.echoed)).toEqual([`${CHECKER} 1 1 2 ${key}`]);
    expect(rework).not.toMatch(/\{\{/);
  });

  test("numbers the findings the inventory has one section for", async () => {
    const w = await runWorkflow(newest(name), FAIL_THEN_PASS);
    expect(findingLines(w.brief("rework-1"))).toEqual(["1. finding A in file a.ts", "2. finding B in file b.ts"]);
  });

  test("the next reviewer is pinned to the head GitHub has, and starts from the inventory that passed", async () => {
    const w = await runWorkflow(newest(name), {
      ...FAIL_THEN_PASS,
      heads: [headOf(1), headOf(2)],
      checks: [{ ok: true, head: headOf(2) }],
    });
    const key = keyOf(w.brief("rework-1"));
    expect(w.brief("review-1")).toContain(`git checkout --detach ${headOf(1)}`);
    const verify = w.brief("review-2");
    expect(verify).toContain(`git checkout --detach ${headOf(2)}`);
    expect(verify).toContain(`git diff ${headOf(1)}..${headOf(2)}`);
    expect(verify).toContain(`passed \`rework-inventory.ts\` for this head`);
    expect(verify).toContain(`round=1 key=${key}`);
    expect(w.mergeQuestion).not.toContain("inventory");
  });

  test("an inventory accepted for an older head is not taken for the head GitHub has now", async () => {
    const w = await runWorkflow(newest(name), {
      ...FAIL_THEN_PASS,
      heads: [headOf(1), headOf(3)],
      checks: [{ ok: true, head: headOf(2) }],
    });
    const verify = w.brief("review-2");
    expect(verify).toContain(`for \`${headOf(2)}\`, but GitHub's head is now \`${headOf(3)}\``);
    expect(verify).toContain(`git checkout --detach ${headOf(3)}`);
  });

  describe("an inventory that is incomplete", () => {
    const wrongHead = [
      `the inventory names head ${headOf(1)}, but the PR head on GitHub is ${headOf(2)}: push the rework, then post or edit it`,
    ];

    test.each([
      ["missing", ["no PR comment starting `<!-- factory:rework round=1 key=key1 head=<sha> -->`: post the class inventory"]],
      ["for another head", wrongHead],
      [
        "for a stale attempt (the same round and head from an earlier run)",
        ["no PR comment starting `<!-- factory:rework round=1 key=key1 head=<sha> -->`"],
      ],
    ])("%s goes back once to an agent that may only fix what is missing, then is checked again", async (_label, problems) => {
      const w = await runWorkflow(newest(name), { ...FAIL_THEN_PASS, checks: [incomplete(problems), { ok: true, head: headOf(2) }] });
      expect(w.checks).toHaveLength(2); // internals-ok: predates the step-trail rule
      const retry = w.brief("inventory-fix-1-1");
      // The diagnostics are not findings: only the round's own findings are listed, numbered 1..2.
      const [, afterDiagnostics] = retry.split("Check diagnostics:");
      const [diagnostics, afterFindings] = afterDiagnostics.split("The round's Blocking findings");
      const [findings] = afterFindings.split("1. Check out");
      expect(diagnostics).toContain(problems[0]);
      expect(findings).not.toContain(problems[0]);
      expect(findingLines(findings)).toEqual(["1. finding A in file a.ts", "2. finding B in file b.ts"]);
      // The pushed head may already be right: the comment alone completes it.
      expect(retry).toContain("make no commit and do not push");
      expect(retry).toContain(`bun ${CHECKER} 1 1 2 ${keyOf(w.brief("rework-1"))}`);
      expect(retry).not.toMatch(/\{\{/);
      // Accepted at the second check: the merge question has nothing to say, the reviewer starts from the inventory.
      expect(w.mergeQuestion).not.toContain("inventory");
      expect(w.brief("review-2")).toContain("passed `rework-inventory.ts` for this head");
    });

    test("one that is still incomplete reaches the merge question and tells the next reviewer not to rely on it", async () => {
      const w = await runWorkflow(newest(name), { ...FAIL_THEN_PASS, checks: [incomplete(), incomplete(wrongHead)] });
      expect(w.checks).toHaveLength(2); // internals-ok: predates the step-trail rule
      expect(w.mergeQuestion).toContain(
        "round 1 rework's class inventory is still incomplete (1 problems, first: the inventory names head",
      );
      const verify = w.brief("review-2");
      expect(verify).toContain("failed `rework-inventory.ts` even after a retry");
      expect(verify).toContain("verify every earlier Blocking finding yourself");
      expect(verify).not.toContain("passed `rework-inventory.ts`");
      expect(verify).toContain(`git checkout --detach ${headOf(2)}`);
    });

    test("a retry that disputes is checked again, and its notes reach the merge question", async () => {
      const w = await runWorkflow(newest(name), {
        ...FAIL_THEN_PASS,
        checks: [incomplete(), incomplete()],
        retry: { outcome: "disputed", notes: "the checker is wrong: finding 2 has no cases" },
      });
      expect(w.checks).toHaveLength(2); // internals-ok: predates the step-trail rule
      expect(w.mergeQuestion).toContain("round 1 rework's class inventory is still incomplete");
      expect(w.mergeQuestion).toContain("the inventory retry disputed: the checker is wrong: finding 2 has no cases");
      expect(w.brief("review-2")).toContain("failed `rework-inventory.ts` even after a retry");
    });

    test("a retry that disputes but leaves a complete inventory is accepted", async () => {
      const w = await runWorkflow(newest(name), {
        ...FAIL_THEN_PASS,
        checks: [incomplete(), { ok: true, head: headOf(2) }],
        retry: { outcome: "disputed", notes: "the first diagnostic was wrong" },
      });
      expect(w.mergeQuestion).not.toContain("inventory");
      expect(w.brief("review-2")).toContain("passed `rework-inventory.ts` for this head");
    });

    test("a retry that disputes with no reason is still named", async () => {
      const w = await runWorkflow(newest(name), {
        ...FAIL_THEN_PASS,
        checks: [incomplete(), incomplete()],
        retry: { outcome: "disputed" },
      });
      expect(w.mergeQuestion).toContain("the inventory retry disputed: (no reason given)");
    });
  });

  describe("on a light review (one round, then the merge question)", () => {
    const LIGHT = { light: true, reason: "12 changed lines" };

    test("a complete inventory leaves the merge question alone", async () => {
      const w = await runWorkflow(newest(name), { size: LIGHT, verdicts: ["fail"] });
      expect(w.checks).toHaveLength(1); // internals-ok: predates the step-trail rule
      expect(w.has("review-2")).toBe(false); // internals-ok: predates the step-trail rule
      expect(w.mergeQuestion).not.toContain("inventory");
    });

    test("an incomplete one, a disputed retry or a retry that fixed nothing is named there", async () => {
      for (const retry of [{ outcome: "fixed" as const }, { outcome: "disputed" as const, notes: "no" }]) {
        const w = await runWorkflow(newest(name), { size: LIGHT, verdicts: ["fail"], checks: [incomplete(), incomplete()], retry });
        expect(w.checks).toHaveLength(2); // internals-ok: predates the step-trail rule
        expect(w.mergeQuestion).toContain("light review (12 changed lines); round 1 findings reworked without a second round");
        expect(w.mergeQuestion).toContain("round 1 rework's class inventory is still incomplete");
      }
    });
  });
});

describe.each(NAMES)("%s: a rework that owes no inventory", (name) => {
  test("a human's guidance asks for no key, no inventory and no check, and the next reviewer verifies on its own", async () => {
    const w = await runWorkflow(newest(name), {
      verdicts: ["fail", "pass"],
      maxRounds: 1,
      answers: { "out-of-rounds-1": { choice: "rework", reason: "close it my way" } },
    });
    expect(w.has("inventory-key-1")).toBe(false); // internals-ok: predates the step-trail rule
    expect(w.checks).toHaveLength(0); // internals-ok: predates the step-trail rule
    expect(w.brief("rework-1")).toContain("close it my way");
    expect(w.brief("rework-1")).not.toContain("class inventory");
    const verify = w.brief("review-2");
    expect(verify).toContain("owes no class inventory (it followed a human's guidance)");
    expect(verify).toContain(`git checkout --detach ${headOf(2)}`);
    expect(verify).not.toContain("passed `rework-inventory.ts`");
    expect(w.mergeQuestion).not.toContain("inventory");
  });

  test("a dispute a human ruled on asks for none either", async () => {
    const w = await runWorkflow(newest(name), {
      verdicts: ["fail", "pass"],
      rework: [{ outcome: "disputed", notes: "finding A is wrong" }],
      answers: { "disputed-1": { choice: "rework", reason: "do as written" } },
    });
    expect(w.checks).toHaveLength(0); // internals-ok: predates the step-trail rule
    const verify = w.brief("review-2");
    expect(verify).toContain("owes no class inventory (it disputed a finding and a human ruled on it)");
    expect(verify).toContain(`git checkout --detach ${headOf(2)}`);
    expect(w.mergeQuestion).not.toContain("inventory");
  });
});

describe.each(NAMES)("%s: CI rework", (name) => {
  test("is not asked for an inventory nothing checks", async () => {
    const w = await runWorkflow(newest(name), { failingChecksOnce: true });
    const brief = w.brief("check-fix-1-1");
    expect(brief).toContain("These CI checks fail");
    expect(brief).not.toContain("class inventory");
    expect(brief).not.toContain("factory:rework");
    expect(brief).not.toMatch(/\{\{/);
    expect(w.checks).toHaveLength(0); // internals-ok: predates the step-trail rule
  });
});

describe("older versions", () => {
  test.each(NAMES.map((name) => [name, name === "tt-review" ? 9 : 8] as const))(
    "%s v%i: the brief, the scope and the steps are as before",
    async (name, v) => {
      const w = await runWorkflow(version(name, v), { ...FAIL_THEN_PASS, checks: [incomplete()] });
      expect(w.checks).toHaveLength(0); // internals-ok: predates the step-trail rule
      expect(w.has("inventory-key-1")).toBe(false); // internals-ok: predates the step-trail rule
      expect(w.brief("rework-1")).not.toContain("class inventory");
      expect(w.brief("rework-1")).toContain("- finding A in file a.ts");
      expect(w.brief("review-1")).not.toContain("checkout --detach");
      expect(w.brief("review-2")).toContain("git diff 1111111111111111111111111111111111111111..HEAD");
      expect(w.brief("review-2")).not.toContain("rework-inventory.ts");
    },
  );
});

const DISPUTE: Dispute = {
  finding: "finding B: rename the store key",
  why: "the key is read by released builds; see src/data/keys.ts:12",
  ifAccepted: "the key stays as it is",
  ifFixed: "a migration that copies the old key",
};
const DISPUTED: Outcome = {
  outcome: "disputed",
  notes: "fixed finding A",
  disputes: [DISPUTE],
  commentUrl: `${PR_URL}#issuecomment-1`,
};

describe.each(NAMES)("%s: a review rework that disputes", (name) => {
  test("the question names each disputed finding, why, and what each answer means, and offers accept-dispute", async () => {
    const w = await runWorkflow(newest(name), {
      verdicts: ["fail", "pass"],
      rework: [DISPUTED],
      answers: { "disputed-1": { choice: "hold" } },
    }).catch(() => world);
    const ask = w.disputeQuestion;
    expect(ask.choices).toEqual(["accept-dispute", "rework", "skip-review", "hold"]);
    expect(ask.title).toContain("disputes 1 of 2 review findings");
    expect(ask.title).toContain("finding B: rename the store key");
    expect(ask.data?.dispute).toBe(`${PR_URL}#issuecomment-1`);
    expect(ask.data?.disputed).toEqual([
      "1. finding B: rename the store key\n   Why rework disputes it: the key is read by released builds; see src/data/keys.ts:12\n   If you accept: the key stays as it is\n   To fix it anyway: a migration that copies the old key",
    ]);
    expect(ask.data?.fixed).toBe("fixed finding A");
  });

  test("accept-dispute posts the ruling and re-reviews the rework with the finding settled, without another rework agent", async () => {
    const w = await runWorkflow(newest(name), {
      verdicts: ["fail", "pass"],
      rework: [DISPUTED],
      answers: { "disputed-1": { choice: "accept-dispute", reason: "released builds read it" } },
    });
    expect(w.comments).toEqual([
      {
        pr: PR_URL,
        body: [
          "<!-- factory:ruling round=1 -->",
          "A human accepted rework's dispute of this finding from review round 1. Later rounds treat it as settled:",
          "",
          "- finding B: rename the store key",
          "",
          "Reason: released builds read it",
        ].join("\n"),
      },
    ]);
    expect(w.handoffs).toEqual(["review", "rework", "review", "risk"]);
    const verify = w.brief("review-2");
    expect(verify).toContain('do not raise them again: "finding B: rename the store key"');
    expect(verify).toContain(`git checkout --detach ${headOf(2)}`);
    expect(w.mergeQuestion).not.toContain("review skipped");
  });

  test("rework overrules the dispute: the human's reason reaches the rework agent, and nothing is settled", async () => {
    const w = await runWorkflow(newest(name), {
      verdicts: ["fail", "pass"],
      rework: [DISPUTED],
      answers: { "disputed-1": { choice: "rework", reason: "write the migration" } },
    });
    expect(w.brief("insisted-rework-1")).toContain("A human overruled your dispute: write the migration");
    expect(w.comments).toEqual([]);
    expect(w.handoffs).toEqual(["review", "rework", "rework", "review", "risk"]);
    expect(w.brief("review-2")).not.toContain("do not raise them again");
  });
});

describe("dispute briefs", () => {
  test.each(["rework", "rework-human", "rework-light"])("%s explains each disputed finding in a PR comment", async (agent) => {
    const brief = await Bun.file(join(ROOT, "factory", "agents", agent, "agent.md")).text();
    for (const part of [
      "<!-- factory:dispute round={{round}} -->",
      "**The finding asks:**",
      "**Why I dispute it:**",
      "**If you accept the dispute:**",
      "**To fix it anyway:**",
      "`commentUrl`",
    ])
      expect(brief).toContain(part);
  });
});

describe("before v12", () => {
  test.each(NAMES.map((name) => [name, name === "tt-review" ? 11 : 10] as const))("%s v%i asks without accept-dispute", async (name, v) => {
    const w = await runWorkflow(version(name, v), {
      verdicts: ["fail", "pass"],
      rework: [{ outcome: "disputed", notes: "finding A is wrong" }],
      answers: { "disputed-1": { choice: "skip-review" } },
    });
    expect(w.disputeQuestion.choices).toEqual(["rework", "skip-review", "hold"]);
  });
});

/** A demand, anywhere in a reviewer's brief, that reaches an earlier finding without excluding the settled ones. */
const REACHES_SETTLED = /(\b(each|every) earlier|\bblock only on (an )?earlier) (?!unsettled)/i;
const ACCEPT = { choice: "accept-dispute" };
const SWEEP = "Verify every earlier unsettled Blocking finding yourself against the commits, sweeping each finding's whole class.";
const acceptedRound = (round: number) =>
  `The round ${round} rework owes no class inventory (it disputed a finding and a human accepted the dispute). ${SWEEP}`;

describe.each(NAMES)("%s: the verify round after an accepted dispute", (name) => {
  const unsettledOnly = (brief: string) => {
    expect(brief).toContain("For each earlier unsettled Blocking finding, say whether it is fixed.");
    expect(brief).toContain('do not raise them again: "finding B: rename the store key"');
    expect(brief).not.toMatch(REACHES_SETTLED);
  };

  test("accepted in round 1: a full sweep of the unsettled findings", async () => {
    const w = await runWorkflow(newest(name), { ...FAIL_THEN_PASS, rework: [DISPUTED], answers: { "disputed-1": ACCEPT } });
    expect(w.brief("review-2")).toContain(acceptedRound(1));
    unsettledOnly(w.brief("review-2"));
  });

  test.each([
    ["passed", [{ ok: true, head: headOf(2) }]],
    ["failed twice", [incomplete(), incomplete()]],
  ])("accepted in round 2, after round 1's inventory %s: round 1's inventory is not cited again", async (_label, checks) => {
    const w = await runWorkflow(newest(name), {
      verdicts: ["fail", "fail", "pass"],
      rework: [{ outcome: "fixed" }, DISPUTED],
      checks,
      answers: { "disputed-2": ACCEPT },
    });
    const verify = w.brief("review-3");
    expect(verify).toContain(acceptedRound(2));
    expect(verify).not.toContain("round=1 key=");
    expect(verify).not.toContain("The round 1 rework");
    unsettledOnly(verify);
  });

  test.each([
    ["passes", [{ ok: true, head: headOf(3) }], "The round 2 rework's class inventory (the comment starting `<!-- factory:rework round=2"],
    ["fails twice", [incomplete(), incomplete()], "Do not rely on it: verify every earlier unsettled Blocking finding yourself"],
  ])("settled stays settled when round 2's inventory %s", async (_label, checks, says) => {
    const w = await runWorkflow(newest(name), {
      verdicts: ["fail", "fail", "pass"],
      rework: [DISPUTED, { outcome: "fixed" }],
      checks,
      answers: { "disputed-1": ACCEPT },
    });
    expect(w.brief("review-3")).toContain(says);
    unsettledOnly(w.brief("review-3"));
  });

  test("settled stays settled when a later dispute is overruled", async () => {
    const w = await runWorkflow(newest(name), {
      verdicts: ["fail", "fail", "pass"],
      rework: [DISPUTED, { ...DISPUTED, disputes: [{ ...DISPUTE, finding: "finding C: drop the index" }] }],
      answers: { "disputed-1": ACCEPT, "disputed-2": { choice: "rework" } },
    });
    const verify = w.brief("review-3");
    expect(verify).toContain(`(it disputed a finding and a human ruled on it). ${SWEEP}`);
    expect(verify).not.toContain("finding C");
    unsettledOnly(verify);
  });

  test("a second accepted dispute adds to the settled findings", async () => {
    const w = await runWorkflow(newest(name), {
      verdicts: ["fail", "fail", "pass"],
      rework: [DISPUTED, { ...DISPUTED, disputes: [{ ...DISPUTE, finding: "finding C: drop the index" }] }],
      answers: { "disputed-1": ACCEPT, "disputed-2": ACCEPT },
    });
    expect(w.brief("review-3")).toContain(acceptedRound(2));
    expect(w.brief("review-3")).toContain('do not raise them again: "finding B: rename the store key"; "finding C: drop the index"');
    expect(w.brief("review-3")).not.toMatch(REACHES_SETTLED);
  });

  test("a human-guided rework whose dispute is accepted", async () => {
    const w = await runWorkflow(newest(name), {
      ...FAIL_THEN_PASS,
      maxRounds: 1,
      rework: [DISPUTED],
      answers: { "out-of-rounds-1": { choice: "rework", reason: "my way" }, "disputed-1": ACCEPT },
    });
    expect(w.brief("review-2")).toContain(acceptedRound(1));
    unsettledOnly(w.brief("review-2"));
  });
});

/** Why a run ended without finishing. */
const failureOf = (run: Promise<World>) =>
  run.then(
    () => "it finished",
    (error) => String(error),
  );

const NOT_NAMED = "(rework named none; read its PR reply)";
const NO_URL = "(rework gave no comment URL; read its PR reply)";
const BARE: Outcome = { outcome: "disputed", notes: "finding A is wrong" };
/** Disputes the question cannot offer to accept: nothing is named. */
const UNNAMED: [string, Outcome][] = [
  ["without disputes", { ...BARE, commentUrl: DISPUTED.commentUrl }],
  ["without disputes or commentUrl", BARE],
  ["with an empty disputes list", { ...DISPUTED, disputes: [] }],
];
const NAMED: [string, Outcome][] = [
  ["with both", DISPUTED],
  ["without commentUrl", { ...BARE, disputes: [DISPUTE] }],
];
/** Replies the schema must still refuse, so the tests above are known to validate. */
const REFUSED: [string, unknown][] = [
  ["a dispute missing a part", { ...DISPUTED, disputes: [{ finding: "f", why: "w", ifAccepted: "a" }] }],
  ["a null commentUrl", { ...DISPUTED, commentUrl: null }],
  ["an unknown outcome", { outcome: "partly", notes: "" }],
  ["no notes", { outcome: "disputed", notes: undefined }],
];
/** The three ways a run reaches a review rework's reply. */
const CONSUMERS: [string, (reply: Outcome) => Scenario][] = [
  ["a plain rework", (reply) => ({ ...FAIL_THEN_PASS, rework: [reply], answers: { "disputed-1": { choice: "skip-review" } } })],
  [
    "a human-guided rework",
    (reply) => ({
      ...FAIL_THEN_PASS,
      maxRounds: 1,
      rework: [reply],
      answers: { "out-of-rounds-1": { choice: "rework", reason: "my way" }, "disputed-1": { choice: "skip-review" } },
    }),
  ],
  [
    "an insisted rework",
    (reply) => ({ ...FAIL_THEN_PASS, rework: [DISPUTED], insisted: reply, answers: { "disputed-1": { choice: "rework" } } }),
  ],
];

describe.each(NAMES)("%s: what a review rework may return", (name) => {
  describe.each(CONSUMERS)("%s", (consumer, scenario) => {
    test.each([
      ["fixed with no dispute metadata", { outcome: "fixed" }],
      ["fixed with an empty disputes list", { outcome: "fixed", disputes: [] }],
    ] as [string, Outcome][])("%s goes on to the merge question", async (_label, reply) => {
      const w = await runWorkflow(newest(name), scenario(reply));
      expect(w.mergeQuestion).toContain("Merge");
    });

    test.each([...NAMED, ...UNNAMED])("disputed %s is accepted by the schema", async (_label, reply) => {
      const run = runWorkflow(newest(name), scenario(reply));
      if (consumer === "an insisted rework") expect(await failureOf(run)).toContain("stopped: rework disputed the human's ruling");
      else expect((await run).disputeQuestion.data?.fixed).toBe(reply.notes);
    });

    test.each(REFUSED)("%s is refused", async (_label, reply) => {
      expect(await failureOf(runWorkflow(newest(name), scenario(reply as Outcome)))).toMatch(/Expected|Missing key|Unexpected key/);
    });
  });

  test.each(UNNAMED)("disputed %s: the question says none was named and offers nothing to accept", async (_label, reply) => {
    const w = await runWorkflow(newest(name), { ...FAIL_THEN_PASS, rework: [reply], answers: { "disputed-1": { choice: "skip-review" } } });
    expect(w.disputeQuestion.title).toBe(
      `Rework disputes review findings on "t": ${NOT_NAMED}. rework (your reason tells it what to do), skip-review (go on to checks and the merge question), or hold?`,
    );
    expect(w.disputeQuestion.choices).toEqual(["rework", "skip-review", "hold"]);
    expect(w.disputeQuestion.data?.dispute).toBe(reply.commentUrl ?? NO_URL);
  });

  test("named disputes without a comment URL can be accepted, and the question says where to read", async () => {
    const w = await runWorkflow(newest(name), { ...FAIL_THEN_PASS, rework: [NAMED[1][1]], answers: { "disputed-1": ACCEPT } });
    expect(w.disputeQuestion.choices).toContain("accept-dispute");
    expect(w.disputeQuestion.data?.dispute).toBe(NO_URL);
  });
});

const NEXT_ROUND = "accept-dispute (you agree; the next round re-reviews the rest of the rework)";
const NO_NEXT_ROUND =
  "accept-dispute (you agree; a light review has one round, so no reviewer looks at the rework again: checks and the merge question come next)";
const TWO: Outcome = { ...DISPUTED, disputes: [DISPUTE, { ...DISPUTE, finding: "finding A: split the file" }] };

describe.each(NAMES)("%s: what accept-dispute says it does is what happens", (name) => {
  test.each([
    ["one finding", DISPUTED, "released builds read it"],
    ["two findings and no reason", TWO, undefined],
    ["no comment URL", { ...BARE, disputes: [DISPUTE] }, "ok"],
  ] as [string, Outcome, string | undefined][])("light review, %s: no further review is promised", async (_label, reply, reason) => {
    const w = await runWorkflow(newest(name), {
      size: { light: true, reason: "12 changed lines" },
      verdicts: ["fail"],
      rework: [reply],
      answers: { "disputed-1": { choice: "accept-dispute", reason } },
    });
    expect(w.disputeQuestion.title).toContain(NO_NEXT_ROUND);
    expect(w.disputeQuestion.title).not.toContain("next round");
    expect(w.handoffs).toEqual(["review", "rework", "risk"]);
    expect(w.comments[0].body).toContain("A light review has one round: no later round reviews the rework.");
    expect(w.comments[0].body).not.toContain("Later rounds");
    expect(w.mergeQuestion).toContain("a human accepted rework's dispute");
  });

  test.each([
    ["round 1", [DISPUTED], "disputed-1", ["review", "rework", "review", "risk"]],
    ["round 2", [{ outcome: "fixed" }, DISPUTED], "disputed-2", ["review", "rework", "review", "rework", "review", "risk"]],
  ] as [string, Outcome[], string, string[]][])(
    "full review, %s: the next round it promises runs",
    async (_label, rework, question, who) => {
      const w = await runWorkflow(newest(name), {
        size: { light: false },
        verdicts: [...rework.map(() => "fail" as const), "pass"],
        rework,
        answers: { [question]: ACCEPT },
      });
      expect(w.disputeQuestion.title).toContain(NEXT_ROUND);
      expect(w.handoffs).toEqual(who);
      expect(w.comments[0].body).not.toContain("light review");
    },
  );

  test("light review with nothing named: no accept-dispute and no promise of another round", async () => {
    const w = await runWorkflow(newest(name), {
      size: { light: true, reason: "12 changed lines" },
      verdicts: ["fail"],
      rework: [BARE],
      answers: { "disputed-1": { choice: "skip-review" } },
    });
    expect(w.disputeQuestion.choices).not.toContain("accept-dispute");
    expect(w.disputeQuestion.title).not.toContain("next round");
  });
});

describe("the reviewer's own brief", () => {
  test("never demands an earlier finding without excluding the settled ones", async () => {
    const brief = await Bun.file(join(ROOT, "factory", "agents", "reviewer", "agent.md")).text();
    expect(brief).not.toMatch(REACHES_SETTLED);
  });
});

// Two review rounds, a rework, a CI fix and the risk rating all run as agents.
const BUSY: Scenario = { verdicts: ["fail", "pass"], failingChecksOnce: true };

describe("review places", () => {
  test.each([
    ["tt-review", 14],
    ["tt-rereview", 13],
    ["tt-review", 13],
    ["tt-rereview", 12],
  ] as const)("%s v%i has no run-wide concurrency; each agent holds a tt-review place, and nothing else does", async (name, v) => {
    expect(concurrencyOf.get(`${name}@${v}`)).toBeUndefined(); // the run below needs the version registered
    const { places } = await runWorkflow(version(name, v), BUSY);
    // Two reviews, a rework, a CI fix and risk: each holds a place while it works.
    const agents = places.filter((p) => p.what === "agent");
    expect(agents.length).toBeGreaterThanOrEqual(5);
    expect(new Set(agents.map((p) => p.held))).toEqual(new Set(["tt-review/2"]));
    // The merge question and the CI waits are where runs sit for hours: they hold no place.
    const idle = places.filter((p) => p.what !== "agent");
    expect(idle.map((p) => p.what)).toEqual(expect.arrayContaining(["question", "checks"]));
    expect(new Set(idle.map((p) => p.held))).toEqual(new Set([""]));
  });

  test.each([
    ["tt-review", 12],
    ["tt-review", 11],
    ["tt-rereview", 11],
    ["tt-rereview", 10],
  ] as const)("%s v%i keeps its run-wide concurrency of 2 and takes no place per agent", async (name, v) => {
    expect(concurrencyOf.get(`${name}@${v}`)).toBe(2);
    const { places } = await runWorkflow(version(name, v), BUSY);
    const agents = places.filter((p) => p.what === "agent");
    expect(agents.length).toBeGreaterThanOrEqual(5);
    expect(new Set(agents.map((p) => p.held))).toEqual(new Set([""]));
  });
});

// Each risk agent answers the next level in `risk`, so what the merge questions name shows which ratings were made and used.
describe("risk ratings", () => {
  const MAIN_MOVED_DURING_CI: Scenario = { conflicting: ["pass-1-mergeable"], risk: ["high", "low"] };
  const MAIN_MOVED_AT_MERGE: Scenario = { conflicting: ["merge-1-mergeable"], risk: ["high", "low"] };

  const ONCE = [
    ["tt-review", 14],
    ["tt-rereview", 13],
    ["tt-review", 15],
    ["tt-rereview", 14],
  ] as const;

  test.each(ONCE)("%s v%i resolves a conflict found after CI before rating, so the one rating is the one asked about", async (name, v) => {
    const w = await runWorkflow(version(name, v), MAIN_MOVED_DURING_CI);
    expect(w.askedRisks).toEqual(["high"]);
  });

  test.each([
    ["tt-review", 13],
    ["tt-rereview", 12],
  ] as const)("%s v%i still rates before resolving, and asks with the second rating", async (name, v) => {
    const w = await runWorkflow(version(name, v), MAIN_MOVED_DURING_CI);
    expect(w.askedRisks).toEqual(["low"]);
  });

  test.each(ONCE)("%s v%i keeps the rating after a conflict fix that leaves the PR diff unchanged", async (name, v) => {
    const w = await runWorkflow(version(name, v), MAIN_MOVED_AT_MERGE);
    expect(w.askedRisks).toEqual(["high", "high"]);
  });

  test.each([
    ["tt-review", 14],
    ["tt-rereview", 13],
  ] as const)("%s v%i rates again when the conflict fix changed the PR diff, or the diff could not be read", async (name, v) => {
    expect((await runWorkflow(version(name, v), { ...MAIN_MOVED_AT_MERGE, diffIds: ["a", "b"] })).askedRisks).toEqual(["high", "low"]);
    expect((await runWorkflow(version(name, v), { ...MAIN_MOVED_AT_MERGE, diffIds: ["", ""] })).askedRisks).toEqual(["high", "low"]);
  });

  test.each([
    ["tt-review", 15],
    ["tt-rereview", 14],
  ] as const)("%s v%i rates again when the edits differ or could not be read", async (name, v) => {
    const read = { base: "base", head: "head", same: false };
    const unread = { base: "", head: "", same: false };
    for (const edits of [
      [read, read],
      [unread, unread],
      [unread, read],
    ]) {
      expect((await runWorkflow(version(name, v), { ...MAIN_MOVED_AT_MERGE, edits })).askedRisks).toEqual(["high", "low"]);
    }
  });
});

// A merge answer, then main moves and a conflict fix merges it in: v16 merges on that answer while the edits are the ones
// rated and checks are green, and asks again otherwise.
describe("a kept merge answer", () => {
  const MAIN_MOVED_AT_MERGE: Scenario = { conflicting: ["merge-1-mergeable"], risk: ["high", "low"] };
  const KEEPS = [
    ["tt-review", 16],
    ["tt-rereview", 15],
  ] as const;

  test.each(KEEPS)("%s v%i merges without a second question when the conflict fix kept the PR's edits", async (name, v) => {
    const w = await runWorkflow(version(name, v), MAIN_MOVED_AT_MERGE);
    expect(w.askedRisks).toEqual(["high"]);
  });

  test.each(KEEPS)("%s v%i asks again when the edits changed or could not be read", async (name, v) => {
    const same = { base: "base", head: "head", same: true };
    for (const second of [
      { base: "base", head: "head", same: false },
      { base: "", head: "", same: false },
    ]) {
      const w = await runWorkflow(version(name, v), { ...MAIN_MOVED_AT_MERGE, edits: [same, second] });
      expect(w.askedRisks).toEqual(["high", "low"]);
    }
  });

  test.each(KEEPS)("%s v%i asks again after a rework answer, whose edits were never approved", async (name, v) => {
    const w = await runWorkflow(version(name, v), { answers: { "ask-merge-1": { choice: "rework", reason: "r" } } });
    expect(w.askedRisks.length).toBe(2);
  });

  test.each([
    ["tt-review", 15],
    ["tt-rereview", 14],
  ] as const)("%s v%i still asks again after the conflict fix", async (name, v) => {
    expect((await runWorkflow(version(name, v), MAIN_MOVED_AT_MERGE)).askedRisks).toEqual(["high", "high"]);
  });
});

// The same two merge questions, with the PR in real Git: the head moves after the first one, and the risk agent would now
// answer "low" instead of "high". Every command the workflow uses to compare the two heads runs for real. The ratings are
// v15's (tt-rereview v14), the last version that asks again after a conflict fix at the merge answer; v16 is checked below.
const RATES: Record<string, number> = { "tt-review": 15, "tt-rereview": 14 };
describe("risk ratings against real Git", () => {
  const askedRisks = async (name: string, states: PrStates, secondPush: Scenario, v = RATES[name]) => {
    const pr = prRepo(states);
    try {
      return (await runWorkflow(version(name, v), { ...secondPush, risk: ["high", "low"], pr })).askedRisks;
    } finally {
      pr.remove();
    }
  };
  const REWORKED: Scenario = { answers: { "ask-merge-1": { choice: "rework", reason: "change it" } } };
  const MERGED_MAIN: Scenario = { conflicting: ["merge-1-mergeable"] };

  test.each(CHANGED)(
    "rates again after a rework changes %s",
    async (_what, states) => {
      expect(await askedRisks("tt-review", states, REWORKED)).toEqual(["high", "low"]);
    },
    60_000,
  );

  test.each(KEPT)(
    "keeps the rating of %s",
    async (_what, states) => {
      expect(await askedRisks("tt-review", states, MERGED_MAIN)).toEqual(["high", "high"]);
    },
    60_000,
  );

  test.each(MOVED_AND_CHANGED)(
    "rates again after main moved with %s",
    async (_what, states) => {
      expect(await askedRisks("tt-review", states, MERGED_MAIN)).toEqual(["high", "low"]);
    },
    60_000,
  );

  test.each(KEPT.slice(0, 4))(
    "v16 merges on the first answer when main moved with %s",
    async (_what, states) => {
      expect(await askedRisks("tt-review", states, MERGED_MAIN, 16)).toEqual(["high"]);
    },
    60_000,
  );

  test.each(MOVED_AND_CHANGED.slice(0, 4))(
    "v16 asks again when main moved with %s",
    async (_what, states) => {
      expect(await askedRisks("tt-review", states, MERGED_MAIN, 16)).toEqual(["high", "low"]);
    },
    60_000,
  );

  test("tt-rereview decides the same way", async () => {
    expect(await askedRisks("tt-rereview", CHANGED[0][1], REWORKED)).toEqual(["high", "low"]);
    expect(await askedRisks("tt-rereview", KEPT[0][1], MERGED_MAIN)).toEqual(["high", "high"]);
  }, 60_000);

  // The merge pairs above are what they claim: the PR's own lines are the same on both sides; only context moved.
  test.each(KEPT.slice(0, 16))(
    "%s leaves the PR's zero-context lines alone",
    (_what, states) => {
      const pr = prRepo(states);
      try {
        pr.advance();
        const edits = (side: { base: string; head: string }) => pr.editLines(side, 0);
        expect(edits(pr.commits.now)).toBe(edits(pr.commits.rated));
      } finally {
        pr.remove();
      }
    },
    60_000,
  );
});
