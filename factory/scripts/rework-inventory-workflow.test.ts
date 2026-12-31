// Drives the newest tt-review and tt-rereview on a scripted fake T3 runtime, from the first review to the merge question,
// and checks what the rework inventory does to the people and agents downstream: the briefs the rework, the inventory
// retry, the CI rework and every reviewer round are given, the commands the checker is run with, and what the merge
// question says. The agent briefs are the real files, rendered by the workflow's own loader, and every agent reply is
// decoded with Effect's own Schema against the `returns` the workflow asked for, as T3 does.
import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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
  size?: { light: boolean; reason?: string; docsOnly?: boolean };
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
  /** What each CI wait finds, in order; past the list, passing. */
  checkRuns?: ("failing" | "passing")[];
  /** The PR's checks as `pullRequests.read` returns them; one failed `check` when unlisted. */
  prChecks?: PrCheck[];
  /** What each CI fix answers, in order; past the list, fixed. */
  checkFix?: { outcome: "fixed" | "disputed"; notes?: string }[];
  /** What each risk agent answers, in order; past the list, low. */
  risk?: ("low" | "medium" | "high")[];
  /** The conflict checks (`<tag>-mergeable`) that find the PR conflicting with main. */
  conflicting?: string[];
  /** What pr-edits.ts prints each pass; past the list, the same edits. */
  edits?: { base: string; head: string; same: boolean }[];
  /**
   * What merge-main.ts prints, by step (`<tag>-merge-main`, v17); unlisted, it leaves the conflict to the agent. A push
   * moves the head GitHub reports on to `head`.
   */
  mergeMain?: Record<
    string,
    { outcome: "pushed" | "left" | "failed"; resolved: string[]; left: string[]; previous?: string; head?: string; edited?: boolean }
  >;
  /** What each conflict agent answers, in order; past the list, fixed. */
  conflictFix?: { outcome: "fixed" | "disputed" | "unfinished"; notes?: string }[];
  /** What the review of a merged head answers; passes when unlisted. */
  mergedVerdict?: "fail";
  /** A real PR in Git: the commands that tell one head's edits from another's run in it, and the next push moves it on. */
  pr?: ReturnType<typeof prRepo>;
  /**
   * How long the command an agent backgrounds runs on after its turn. An agent whose brief names `t3_background_wait`
   * yields like that, as Claude does: the call only registers the task.
   */
  commandMs?: number;
  /** The first PR-body check fails, so a body-fix agent runs. */
  bodyFailsOnce?: boolean;
};
type PrCheck = { name: string; status: string; url: string | null; required?: boolean; placeholder?: boolean };
type Event = {
  kind: "step" | "agent" | "ask";
  name: string;
  brief?: string;
  title?: string;
  echoed?: string;
  choices?: string[];
  data?: Record<string, unknown>;
};

/** The role an agent's brief opens with. */
const roleOf = (brief: string) => /\*\*([a-z -]+) agent\*\*/.exec(brief)![1];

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
  conflictCalls = 0;
  checkWaits = 0;
  checkFixes = 0;
  /** The bodies of the PR comments posted through T3's pull-request comment. */
  posted: string[] = [];
  /** Each agent's brief, in the order they were handed work. */
  briefs: string[] = [];
  /** Each question asked: its title, choices and data. */
  questions: { title: string; choices?: string[]; data?: Record<string, unknown> }[] = [];
  ciFailed = false;
  bodyFailed = false;
  /** Agents that ended a turn with a command running, and those among them asked for a result before it finished. */
  yielded: string[] = [];
  askedEarly: string[] = [];
  /** The head merge-main.ts pushed, and the head GitHub reports: the old one until the run has waited for the new one. */
  pushed = "";
  reported = "";
  /** What left the run, in order: the role of each agent handed work, each question asked and each merge. */
  sent: string[] = [];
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
    return this.events.filter((e) => e.kind === "agent").map((e) => roleOf(e.brief!));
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

const BASE = readConfig();
const FINDINGS = ["finding A in file a.ts", "finding B in file b.ts"];
const headOf = (round: number) => String(round).repeat(40);

const stepResult = async (name: string, effect: Eff): Promise<unknown> => {
  const { scenario } = world;
  if (name.startsWith("load-") || /-conflict-brief(-\d+)?$/.test(name)) {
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
  if (name.startsWith("reviewed-head-")) {
    if (name.includes("@merge-")) return world.reported;
    return scenario.heads?.[Number(/\d+/.exec(name)![0]) - 1] ?? headOf(Number(/\d+/.exec(name)![0]));
  }
  if (name.endsWith("-await-head")) {
    return answeringCommands(
      (call) => {
        world.commands.push(call);
        world.reported = world.pushed;
        return world.pushed;
      },
      () => effect.run(),
    );
  }
  if (name.startsWith("docs-size-")) return JSON.stringify({ ...scenario.size, head: "d".repeat(40) });
  if (name.startsWith("docs-merge-")) {
    world.sent.push("merged");
    return "merged";
  }
  if (name.endsWith("-merged-size")) return JSON.stringify(scenario.size ?? { light: false });
  if (name.startsWith("body-check-")) {
    const ok = !scenario.bodyFailsOnce || world.bodyFailed;
    world.bodyFailed = true;
    return JSON.stringify({ ok, problems: ok ? [] : ["no Evidence section"] });
  }
  if (name.startsWith("paused-")) return false;
  if (name.startsWith("reviewer-gate")) return JSON.stringify({ choice: "sol", by: "size", reason: "12 lines" });
  if (name.startsWith("reviewer-chosen")) return JSON.stringify({ choice: "sol", by: "size", reason: "12 lines" });
  if (name.endsWith("-mergeable")) return scenario.conflicting?.includes(name) ? "CONFLICTING" : "MERGEABLE";
  if (name.endsWith("-merge-main")) {
    const merged = scenario.mergeMain?.[name] ?? { outcome: "left", resolved: [], left: ["src/a.ts"] };
    if (merged.outcome === "pushed") {
      world.pushed = merged.head ?? "";
      world.reported = merged.previous ?? "";
      scenario.pr?.advance();
    }
    return JSON.stringify(merged);
  }
  if (name.endsWith("-merge-main-comment")) return undefined;
  if (/-conflict-comment(-\d+)?$/.test(name) || name.startsWith("red-checks-comment-")) return effect.run();
  if (/-conflict-(escalate|hold-label)(-\d+)?$|^(red-checks-hold-label|escalate-red-checks|escalate-check-dispute)-/.test(name)) {
    return answeringCommands(
      (call) => {
        world.commands.push(call);
        return "ok";
      },
      () => effect.run(),
    );
  }
  if (scenario.pr && name.startsWith("pr-edits-")) {
    return answeringCommands(scenario.pr.run, () => effect.run());
  }
  if (name.startsWith("pr-edits-")) {
    return JSON.stringify(scenario.edits?.[Number(/\d+/.exec(name)![0]) - 1] ?? { base: "base", head: "head", same: true });
  }
  if (name.startsWith("checklist-")) return JSON.stringify({ eligible: false, changedLines: 2, deletedFiles: 0, guardProblems: [] });
  // v19 (rereview v18) reads the PR's checks through T3; the versions before it ask `gh pr checks`.
  if (name.startsWith("list-failing-"))
    return answeringCommands(
      () => "check: https://example.com",
      () => effect.run(),
    );
  if (/^(do-merge|auto-merge)-\d+$/.test(name)) {
    world.sent.push("merged");
    return undefined;
  }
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
  if (["to-draft", "unescalate", "mark-ready", "sync-and-deploy", "dispatch-next"].includes(name)) return "ok";
  throw new Error(`unexpected step ${name}`);
};

type AgentOptions = { brief?: string; returns?: unknown; quiet?: string; timeout?: string };

const duration = (text: string) => {
  const [, count, unit] = /^(\d+) (minute|hour)s?$/.exec(text)!;
  return Number(count) * (unit === "hour" ? 3_600_000 : 60_000);
};
/**
 * T3's agent step when a turn ends with no result and a command still running (`WorkflowAgentThreads.result` in the
 * installed 0.1.17 nightly): without `quiet` the thread is asked for its result at once; with it, the step waits that long
 * for a later turn (the one the finished command wakes) to submit. `timeout` bounds the whole step either way. Returns
 * whether the result is demanded while the command still runs.
 */
const demandedEarly = (options: AgentOptions, commandMs: number) =>
  commandMs > (options.quiet ? duration(options.quiet) : 0) || commandMs >= duration(options.timeout!);

/** What the agent answers, decoded as T3 decodes it: a reply the workflow's schema refuses fails the run. */
const answer = (options: AgentOptions, reply: unknown) => ({
  value: Schema.decodeUnknownSync(options.returns as Schema.Decoder<unknown>)(reply, { onExcessProperty: "error" }),
});

const agentResult = (name: string, options: AgentOptions): unknown => {
  const { scenario } = world;
  world.events.push({ kind: "agent", name, brief: options.brief });
  world.places.push({ what: "agent", held: world.holding });
  world.sent.push(roleOf(options.brief!));
  world.briefs.push(options.brief!);
  const round = Number(/\d+/.exec(name)?.[0]);
  if (scenario.commandMs !== undefined && options.brief!.includes("t3_background_wait")) {
    const role = roleOf(options.brief!);
    world.yielded.push(role);
    if (demandedEarly(options, scenario.commandMs)) {
      world.askedEarly.push(role);
      // #144: asked with its check still queued, the conflict agent handed in an unfinished merge as disputed.
      if (/-conflict-fix(-\d+)?$/.test(name)) return answer(options, { outcome: "disputed", notes: "the check is still queued" });
    }
  }
  if (/^review-\d+(@merge-.+)?$/.test(name)) {
    // `verdicts` are the first review's; a review of a merged head passes.
    const verdict = name.includes("@") ? (scenario.mergedVerdict ?? "pass") : (scenario.verdicts?.[round - 1] ?? "pass");
    return answer(options, { verdict, findings: verdict === "fail" ? (scenario.findings ?? FINDINGS) : [] });
  }
  if (/^rework-\d+(@merge-.+)?$/.test(name))
    return answer(options, { notes: "", ...(scenario.rework?.[round - 1] ?? { outcome: "fixed" }) });
  if (name.startsWith("inventory-fix-")) return answer(options, { notes: "", ...(scenario.retry ?? { outcome: "fixed" }) });
  if (/^risk-\d+$/.test(name)) return answer(options, { level: scenario.risk?.[world.riskCalls++] ?? "low" });
  if (/-conflict-fix(-\d+)?$/.test(name)) {
    const reply = scenario.conflictFix?.[world.conflictCalls++] ?? { outcome: "fixed" };
    if (reply.outcome === "fixed") scenario.pr?.advance();
    return answer(options, { notes: "", ...reply });
  }
  if (name.startsWith("feedback-rework-")) {
    scenario.pr?.advance();
    return answer(options, { outcome: "fixed", notes: "" });
  }
  if (name.startsWith("insisted-rework-")) return answer(options, { notes: "", ...(scenario.insisted ?? { outcome: "fixed" }) });
  if (name.startsWith("body-fix-")) return answer(options, { outcome: "fixed", notes: "" });
  if (name.startsWith("check-fix-")) {
    world.ciFailed = false;
    return answer(options, { notes: "", ...(scenario.checkFix?.[world.checkFixes++] ?? { outcome: "fixed" }) });
  }
  throw new Error(`unexpected agent ${name}`);
};

const askResult = (name: string, options: { title: string; choices?: string[]; data?: Record<string, unknown> }) => {
  world.events.push({ kind: "ask", name, title: options.title, choices: options.choices, data: options.data });
  world.places.push({ what: "question", held: world.holding });
  world.sent.push("question");
  world.questions.push({ title: options.title, choices: options.choices, data: options.data });
  return some(world.scenario.answers?.[name] ?? { choice: "merge" });
};
const waitResult = (name: string) => {
  world.events.push({ kind: "step", name });
  world.places.push({ what: "checks", held: world.holding });
  const listed = world.scenario.checkRuns?.[world.checkWaits++];
  const failing = listed ? listed === "failing" : world.scenario.failingChecksOnce === true && name === "await-checks-1";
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
    {
      wait: (name: string) => new Eff(() => waitResult(name)),
      read: () =>
        new Eff(() => ({
          checks: world.scenario.prChecks ?? [{ name: "check", status: "failure", url: "https://example.com" }],
        })),
      comment: (_target: unknown, body: string) =>
        new Eff(() => {
          world.posted.push(body);
        }),
    },
    { get: (target, key) => (key in target ? target[key as "wait" | "read" | "comment"] : anything) },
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

const loading: Registered[] = [];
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
/** Every registered version of both workflows. */
const CURRENT = registered.map((w) => [w.name, w.version] as const);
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
    (error: unknown) => String(error),
  );
/** The message of the error that ended a run; empty when it finished. */
const stopReason = (run: Promise<World>) =>
  run.then(
    () => "",
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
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
  test.each(CURRENT)("%s v%i has no run-wide concurrency; each agent holds a tt-review place, and nothing else does", async (name, v) => {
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
});

// Each risk agent answers the next level in `risk`, so what the merge questions name shows which ratings were made and used.
describe("risk ratings", () => {
  const MAIN_MOVED_DURING_CI: Scenario = { conflicting: ["pass-1-mergeable"], risk: ["high", "low"] };
  const MAIN_MOVED_AT_MERGE: Scenario = { conflicting: ["merge-1-mergeable"], risk: ["high", "low"] };

  test.each(CURRENT)(
    "%s v%i resolves a conflict found after CI before rating, so the one rating is the one asked about",
    async (name, v) => {
      const w = await runWorkflow(version(name, v), MAIN_MOVED_DURING_CI);
      expect(w.askedRisks).toEqual(["high"]);
    },
  );

  test.each(CURRENT)("%s v%i rates again when the edits differ or could not be read", async (name, v) => {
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

// A merge answer, then main moves and a conflict fix merges it in: the run merges on that answer while the edits are the
// ones rated and checks are green, and asks again otherwise.
describe("a kept merge answer", () => {
  const MAIN_MOVED_AT_MERGE: Scenario = { conflicting: ["merge-1-mergeable"], risk: ["high", "low"] };
  const KEEPS = CURRENT;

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
});

// The same two merge questions, with the PR in real Git: the head moves after the first one, and the risk agent would now
// answer "low" instead of "high". Every command the workflow uses to compare the two heads runs for real. A conflict fix
// that keeps the PR's edits merges on the first answer; anything else asks again with a new rating.
describe("risk ratings against real Git", () => {
  const askedRisks = async (name: string, states: PrStates, secondPush: Scenario) => {
    const pr = prRepo(states);
    try {
      return (await runWorkflow(newest(name), { ...secondPush, risk: ["high", "low"], pr })).askedRisks;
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
    "keeps the rating and the merge answer of %s",
    async (_what, states) => {
      expect(await askedRisks("tt-review", states, MERGED_MAIN)).toEqual(["high"]);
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

  test("tt-rereview decides the same way", async () => {
    expect(await askedRisks("tt-rereview", CHANGED[0][1], REWORKED)).toEqual(["high", "low"]);
    expect(await askedRisks("tt-rereview", KEPT[0][1], MERGED_MAIN)).toEqual(["high"]);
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

// v17 (tt-rereview v16): merge-main.ts goes first on every conflict; the agent only gets what it leaves.
describe("a conflict merge-main.ts resolves", () => {
  const MERGED = "c".repeat(40);
  const PUSHED = {
    outcome: "pushed" as const,
    resolved: ["bun.lock", "src/a.ts"],
    left: [] as string[],
    previous: headOf(1),
    head: MERGED,
    edited: false,
  };
  const EDITED = { ...PUSHED, edited: true };
  const LIGHT_REWORK = "light rework";

  test.each(NAMES)("%s: pushed with the PR's edits unchanged, no agent runs for it and the PR is asked about once", async (name) => {
    const w = await runWorkflow(newest(name), {
      conflicting: ["pre-ready-mergeable", "pass-1-mergeable"],
      mergeMain: { "pre-ready-merge-main": PUSHED, "pass-1-merge-main": PUSHED },
    });
    expect(w.handoffs).toEqual(["review", "risk"]);
    expect(w.askedRisks).toEqual(["low"]);
  });

  /** Where a run can push a mechanical merge: the conflict check that finds it, and the pass it comes in. */
  const SITES = ["pre-ready", "pass-1", "merge-1"];
  const EVERY = NAMES.flatMap((name) => SITES.map((tag) => [name, tag] as const));
  const merged = (tag: string, result = EDITED): Scenario => ({
    conflicting: [`${tag}-mergeable`],
    mergeMain: { [`${tag}-merge-main`]: result },
  });
  // What one run sends out, by where the merge that changed the edits came: a review of the merged head comes before the
  // question about it, and after a merge answer it is asked again.
  const REVIEWED_AGAIN: Record<string, string[]> = {
    "pre-ready": ["review", "review", "risk", "question", "merged"],
    "pass-1": ["review", "review", "risk", "question", "merged"],
    "merge-1": ["review", "risk", "question", "review", "question", "merged"],
  };

  test.each(EVERY)("%s: a merge at %s that changed the PR's edits is reviewed on that head before the next question", async (name, tag) => {
    const w = await runWorkflow(newest(name), merged(tag));
    expect(w.sent).toEqual(REVIEWED_AGAIN[tag]);
    // The head GitHub reports only after the run has waited for it: the one the merge pushed.
    const brief = w.brief(`review-1@merge-${tag}`);
    expect(brief).toContain(`git checkout --detach ${MERGED}`);
    expect(brief).toContain("Review the whole PR against `origin/main`");
    expect(w.mergeQuestion === undefined).toBe(false);
    const questions = w.events.filter((e) => e.kind === "ask").map((e) => e.title);
    expect(questions.at(-1)).toContain("reviewed again after merge-main.ts changed the PR's edits");
  });

  test.each(EVERY)("%s: a merge at %s that changed none of them is not reviewed again", async (name, tag) => {
    const w = await runWorkflow(newest(name), merged(tag, PUSHED));
    expect(w.sent).toEqual(["review", "risk", "question", "merged"]);
  });

  test.each(NAMES)("%s: a merge answer given before the edits changed is not carried over", async (name) => {
    const w = await runWorkflow(newest(name), {
      ...merged("merge-1"),
      // The second answer holds the PR: nothing may merge on the first.
      answers: { "ask-merge-2": { choice: "hold" } },
    }).catch(() => world);
    expect(w.sent).toEqual(["review", "risk", "question", "review", "question"]);
  });

  test.each(NAMES)("%s: a carried answer is dropped when a later merge changes the edits", async (name) => {
    const w = await runWorkflow(newest(name), {
      conflicting: ["merge-1-mergeable", "pass-2-mergeable"],
      mergeMain: { "merge-1-merge-main": PUSHED, "pass-2-merge-main": { ...EDITED, previous: MERGED, head: "e".repeat(40) } },
    });
    expect(w.sent).toEqual(["review", "risk", "question", "review", "question", "merged"]);
  });

  test.each(EVERY)("%s: a failed review of the merged head at %s goes to rework before anyone is asked", async (name, tag) => {
    const w = await runWorkflow(newest(name), { ...merged(tag), size: { light: true, reason: "12 changed lines" }, mergedVerdict: "fail" });
    const asked = tag === "merge-1" ? ["review", "risk", "question"] : ["review"];
    expect(w.sent.slice(0, asked.length + 2)).toEqual([...asked, "review", "rework"]);
    expect(w.sent.at(-1)).toBe("merged");
    const questions = w.events.filter((e) => e.kind === "ask").map((e) => e.title);
    expect(questions.at(-1)).toContain("round 1 findings reworked without a second round");
  });

  test.each(NAMES)("%s: a finding a human settled stays settled for the review of the merged head", async (name) => {
    const w = await runWorkflow(newest(name), {
      verdicts: ["fail", "pass"],
      rework: [DISPUTED],
      answers: { "disputed-1": ACCEPT },
      ...merged("pre-ready"),
    });
    expect(w.brief("review-1@merge-pre-ready")).toContain('do not raise them again: "finding B: rename the store key"');
  });

  test.each(NAMES)("%s: a merge that does not say whether the edits changed is reviewed", async (name) => {
    const { edited: _edited, ...unknown } = PUSHED;
    const w = await runWorkflow(newest(name), merged("pass-1", unknown as typeof PUSHED));
    expect(w.brief("review-1@merge-pass-1")).toContain(`git checkout --detach ${MERGED}`);
  });

  test.each(NAMES)("%s: each of two merges that changed the edits is reviewed", async (name) => {
    const w = await runWorkflow(newest(name), {
      conflicting: ["pre-ready-mergeable", "pass-1-mergeable"],
      mergeMain: { "pre-ready-merge-main": EDITED, "pass-1-merge-main": { ...EDITED, previous: MERGED, head: "e".repeat(40) } },
    });
    expect(w.brief("review-1@merge-pre-ready")).toContain(`git checkout --detach ${MERGED}`);
    expect(w.brief("review-1@merge-pass-1")).toContain(`git checkout --detach ${"e".repeat(40)}`);
  });

  test.each(EVERY)("%s: a docs only PR has no reviewer for a merge at %s", async (name, tag) => {
    const w = await runWorkflow(newest(name), { ...merged(tag), size: { light: true, reason: "docs only", docsOnly: true } });
    expect(w.handoffs).toEqual([]);
  });

  test.each(NAMES)("%s: the wait for the pushed head outlasts GitHub reporting the old one", async (name) => {
    const w = await runWorkflow(newest(name), merged("pre-ready"));
    const call = w.commands.find((c) => c.args.join(" ").includes("GitHub still"))!;
    const dir = mkdtempSync(join(tmpdir(), "tt-await-head-"));
    // `gh` reports the old head twice, then the pushed one; `sleep` returns at once.
    const fake = (file: string, body: string) => writeFileSync(join(dir, file), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    fake("sleep", "exit 0");
    const wait = (reports: string) => {
      rmSync(join(dir, "calls"), { force: true });
      fake("gh", `echo x >> '${dir}/calls'; [ $(wc -l < '${dir}/calls') -gt 2 ] && echo ${reports} || echo ${headOf(1)}`);
      return Bun.spawnSync([call.command, ...call.args], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } });
    };
    try {
      expect(wait(MERGED).stdout.toString().trim()).toBe(MERGED);
      // A head that never moves fails the step, so the run pauses instead of reviewing the old head.
      expect(wait(headOf(1)).exitCode).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test.each(NAMES)("%s: anything it leaves goes to the conflict agent as before", async (name) => {
    for (const outcome of ["left", "failed"] as const) {
      const w = await runWorkflow(newest(name), {
        conflicting: ["merge-1-mergeable"],
        mergeMain: { "merge-1-merge-main": { outcome, resolved: [], left: ["src/SessionScreen.tsx"] } },
      });
      expect(w.handoffs).toContain(LIGHT_REWORK);
    }
  });

  test.each([
    ["tt-review", 16],
    ["tt-rereview", 15],
  ] as const)("%s v%i never runs it: the agent resolves every conflict", async (name, v) => {
    const w = await runWorkflow(version(name, v), { ...merged("pre-ready") });
    expect(w.sent).toEqual(["review", LIGHT_REWORK, "risk", "question", "merged"]);
  });
});

// v18 (tt-rereview v17): a conflict the agent leaves asks a human, with the agent's notes on the PR, instead of v17's silent
// label and stopped run. An agent whose turn ended before it pushed gets one more go first.
describe("a conflict no agent resolved", () => {
  const LIGHT_REWORK = "light rework";
  const AT_MERGE = "merge-1";
  const conflict = (conflictFix: Scenario["conflictFix"], answers: Scenario["answers"] = {}): Scenario => ({
    conflicting: [`${AT_MERGE}-mergeable`],
    conflictFix,
    answers,
  });
  const NOTES = "Resolved package.json; scripts/check.ts needs a decision on which runner picks the factory tests.";
  const question = (w: World) => w.questions.find((q) => q.choices?.includes("resolved"));
  const lightBriefs = (w: World) => w.briefs.filter((b) => roleOf(b) === LIGHT_REWORK);

  test.each(NAMES)("%s: an unfinished agent gets one more go, told where the first one stopped", async (name) => {
    const w = await runWorkflow(newest(name), conflict([{ outcome: "unfinished", notes: NOTES }]));
    expect(w.handoffs.filter((r) => r === LIGHT_REWORK)).toHaveLength(2);
    expect(lightBriefs(w)[1]).toContain(NOTES);
    expect(question(w)).toBeUndefined();
    expect(w.sent.at(-1)).toBe("merged");
  });

  test.each(NAMES)("%s: a disputed conflict posts the agent's notes and asks retry, resolved or hold", async (name) => {
    const w = await runWorkflow(
      newest(name),
      conflict([{ outcome: "disputed", notes: NOTES }], { [`${AT_MERGE}-conflict-question`]: { choice: "resolved" } }),
    );
    expect(question(w)?.choices).toEqual(["retry", "resolved", "hold"]);
    expect(question(w)?.data).toEqual({ pr: PR_URL, notes: NOTES });
    const posted = w.posted.find((body) => body.includes("factory:conflict-unresolved"));
    expect(posted).toContain(NOTES);
    for (const choice of ["**retry**", "**resolved**", "**hold**", "t3 workflow start tt-rereview"]) expect(posted).toContain(choice);
    // resolved: the human pushed the merge, so no agent runs again and the run goes on to the merge.
    expect(w.handoffs.filter((r) => r === LIGHT_REWORK)).toHaveLength(1);
    expect(w.sent.at(-1)).toBe("merged");
  });

  test.each(NAMES)("%s: retry hands the human's reason to a fresh agent", async (name) => {
    const w = await runWorkflow(
      newest(name),
      conflict([{ outcome: "disputed", notes: NOTES }], {
        [`${AT_MERGE}-conflict-question`]: { choice: "retry", reason: "keep the branch's runner" },
      }),
    );
    const briefs = lightBriefs(w);
    expect(briefs).toHaveLength(2);
    expect(briefs[1]).toContain("Human guidance: keep the branch's runner");
    expect(w.sent.at(-1)).toBe("merged");
  });

  test.each(NAMES)("%s: a second unfinished agent is asked about, not retried again", async (name) => {
    const w = await runWorkflow(
      newest(name),
      conflict(
        [
          { outcome: "unfinished", notes: NOTES },
          { outcome: "unfinished", notes: NOTES },
        ],
        { [`${AT_MERGE}-conflict-question-2`]: { choice: "resolved" } },
      ),
    );
    expect(w.handoffs.filter((r) => r === LIGHT_REWORK)).toHaveLength(2);
    expect(question(w)?.title).toContain("did not finish");
  });

  test.each(NAMES)("%s: hold labels the PR for a human and stops", async (name) => {
    const scenario = conflict([{ outcome: "disputed", notes: NOTES }], { [`${AT_MERGE}-conflict-question`]: { choice: "hold" } });
    expect(await stopReason(runWorkflow(newest(name), scenario))).toBe("stopped: held: conflicts with main");
    expect(world.commands.map((c) => c.args.join(" "))).toContain(`pr edit ${PR_URL} --add-label ready-for-human`);
  });

  test.each([
    ["tt-review", 17],
    ["tt-rereview", 16],
  ] as const)("%s v%i labels the PR and stops without a question, as before", async (name, v) => {
    expect(await stopReason(runWorkflow(version(name, v), conflict([{ outcome: "disputed", notes: NOTES }])))).toBe(
      "stopped: rework could not resolve conflicts with main",
    );
    expect(question(world)).toBeUndefined();
    expect(world.commands.map((c) => c.args.join(" "))).toContain(`pr edit ${PR_URL} --add-label ready-for-human`);
  });
});

// v19 (tt-rereview v18): #154's run stopped on red checks without asking anyone, and the PR sat for five days.
describe("checks no CI fix turned green", () => {
  const NOTES = "keyboard-footer still cannot find + Add set; the flow may be at fault.";
  const LABEL = `pr edit ${PR_URL} --add-label ready-for-human`;
  const question = (w: World) => w.questions.filter((q) => q.choices?.includes("resolved"));
  const fixBriefs = (w: World) => w.briefs.filter((b) => b.includes("These CI checks fail"));
  const labelled = (w: World) => w.commands.some((c) => c.args.join(" ") === LABEL);
  const RED = ["failing", "failing", "failing"] as const;
  const red = (more: Partial<Scenario>): Scenario => ({
    checkRuns: [...RED],
    checkFix: [{ outcome: "fixed" }, { outcome: "fixed", notes: NOTES }],
    ...more,
  });

  test.each(NAMES)("%s: posts what fails with the last notes, asks, and goes on once a human turned them green", async (name) => {
    const w = await runWorkflow(newest(name), red({ answers: { "red-checks-question-1-3": { choice: "resolved" } } }));
    expect(question(w)).toHaveLength(1);
    expect(question(w)[0].choices).toEqual(["retry", "resolved", "hold"]);
    expect(question(w)[0].data).toEqual({ pr: PR_URL, failing: "check: https://example.com", notes: NOTES });
    const posted = w.posted.find((body) => body.includes("factory:red-checks"));
    for (const part of ["check: https://example.com", NOTES, "**retry**", "**resolved**", "**hold**", "t3 workflow start tt-rereview"])
      expect(posted).toContain(part);
    expect(posted).not.toContain("<first>");
    expect(fixBriefs(w)).toHaveLength(2);
    expect(labelled(w)).toBe(false);
    expect(w.sent.at(-1)).toBe("merged");
  });

  test.each(NAMES)("%s: resolved with checks still red asks again and starts no agent", async (name) => {
    const w = await runWorkflow(
      newest(name),
      red({
        checkRuns: [...RED, "failing"],
        answers: { "red-checks-question-1-3": { choice: "resolved" }, "red-checks-question-1-4": { choice: "resolved" } },
      }),
    );
    expect(question(w)).toHaveLength(2);
    expect(fixBriefs(w)).toHaveLength(2);
    expect(w.sent.at(-1)).toBe("merged");
  });

  test.each(NAMES)("%s: retry gives a fresh agent the human's reason and the earlier notes, once", async (name) => {
    const w = await runWorkflow(
      newest(name),
      red({
        checkRuns: [...RED, "failing"],
        answers: {
          "red-checks-question-1-3": { choice: "retry", reason: "the flow is wrong, not the app" },
          "red-checks-question-1-5": { choice: "resolved" },
        },
      }),
    );
    expect(fixBriefs(w)).toHaveLength(3);
    expect(fixBriefs(w)[2]).toContain("Human guidance: the flow is wrong, not the app");
    expect(fixBriefs(w)[2]).toContain(NOTES);
    // The retry left them red: asked again, not fixed again.
    expect(question(w)).toHaveLength(2);
    expect(w.sent.at(-1)).toBe("merged");
  });

  test.each(NAMES)("%s: a CI fix that disputes the check is asked about at once, and a retry follows the answer", async (name) => {
    const w = await runWorkflow(newest(name), {
      checkRuns: ["failing"],
      checkFix: [{ outcome: "disputed", notes: NOTES }],
      answers: { "red-checks-question-1-1": { choice: "retry", reason: "fix it here" } },
    });
    expect(question(w)).toHaveLength(1);
    expect(question(w)[0].title).toContain("needs your decision");
    expect(fixBriefs(w)).toHaveLength(2);
    expect(fixBriefs(w)[1]).toContain("Human guidance: fix it here");
    expect(w.sent.at(-1)).toBe("merged");
  });

  test.each(NAMES)("%s: hold labels the PR for a human and stops", async (name) => {
    const scenario = red({ answers: { "red-checks-question-1-3": { choice: "hold" } } });
    expect(await stopReason(runWorkflow(newest(name), scenario))).toBe("stopped: held: checks failing");
    expect(labelled(world)).toBe(true);
  });

  /** Every GitHub conclusion T3 counts as failing, with the status its GitHub adapter gives it. */
  const FAILING_CONCLUSIONS = {
    FAILURE: "failure",
    ERROR: "failure",
    TIMED_OUT: "failure",
    STARTUP_FAILURE: "failure",
    CANCELLED: "cancelled",
    ACTION_REQUIRED: "action-required",
  };
  const check = (name: string, status: string, more: Partial<PrCheck> = {}): PrCheck => ({
    name,
    status,
    url: `https://ci/${name}`,
    ...more,
  });
  const line = (name: string) => `${name}: https://ci/${name}`;
  /** What the first question, its PR comment and the last CI fix before it were told fails. */
  const told = async (name: string, prChecks: PrCheck[]) => {
    const w = await runWorkflow(newest(name), red({ prChecks, answers: { "red-checks-question-1-3": { choice: "resolved" } } }));
    const posted = w.posted.find((body) => body.includes("factory:red-checks"))!;
    return { listed: question(w)[0].data!.failing as string, posted, briefs: fixBriefs(w) };
  };

  describe.each(Object.entries(FAILING_CONCLUSIONS))("a check that concluded %s", (conclusion, status) => {
    const odd = check(`maestro-${conclusion}`, status);

    test.each(NAMES)("%s: is listed on its own", async (name) => {
      const { listed, posted, briefs } = await told(name, [odd, check("lint", "success")]);
      expect(listed).toBe(line(odd.name));
      expect(posted).toContain(line(odd.name));
      for (const brief of briefs) expect(brief).toContain(line(odd.name));
    });

    test.each(NAMES)("%s: is listed beside an ordinary failure", async (name) => {
      const { listed, posted, briefs } = await told(name, [check("unit", "failure"), odd]);
      expect(listed).toBe(`${line("unit")}\n${line(odd.name)}`);
      expect(posted).toContain(listed);
      for (const brief of briefs) expect(brief).toContain(listed);
    });
  });

  test.each(NAMES)("%s: a check that does not make the wait fail is left out", async (name) => {
    const green = ["success", "skipped", "neutral", "pending"].map((status) => check(status, status));
    const { listed } = await told(name, [...green, check("approval", "action-required", { placeholder: true }), check("unit", "failure")]);
    expect(listed).toBe(line("unit"));
  });

  test.each(NAMES)("%s: with required checks, only those are listed", async (name) => {
    const prChecks = [
      check("optional", "failure", { required: false }),
      check("unmarked", "cancelled"),
      check("gate", "cancelled", { required: true }),
    ];
    expect((await told(name, prChecks)).listed).toBe(line("gate"));
  });

  test.each(NAMES)("%s: a placeholder marked required does not narrow the list", async (name) => {
    const prChecks = [check("approval", "action-required", { required: true, placeholder: true }), check("unit", "failure")];
    expect((await told(name, prChecks)).listed).toBe(line("unit"));
  });

  test.each(NAMES)("%s: a check without a link is listed by name", async (name) => {
    expect((await told(name, [check("status-only", "failure", { url: null })])).listed).toBe("status-only");
  });

  test.each(NAMES)("%s: a disputed check and every later question list the omitted kinds too", async (name) => {
    const prChecks = [check("journey", "cancelled"), check("startup", "failure")];
    const listed = `${line("journey")}\n${line("startup")}`;
    const w = await runWorkflow(newest(name), {
      checkRuns: ["failing", "failing", "failing"],
      checkFix: [{ outcome: "disputed", notes: NOTES }],
      prChecks,
      answers: {
        "red-checks-question-1-1": { choice: "retry" },
        "red-checks-question-1-2": { choice: "resolved" },
        "red-checks-question-1-3": { choice: "resolved" },
      },
    });
    expect(question(w).map((q) => q.data!.failing)).toEqual([listed, listed, listed]);
    expect(fixBriefs(w)).toHaveLength(2);
    for (const brief of fixBriefs(w)) expect(brief).toContain(listed);
  });

  test.each([
    ["tt-review", 18],
    ["tt-rereview", 17],
  ] as const)("%s v%i labels the PR and stops without a question, as before", async (name, v) => {
    expect(await stopReason(runWorkflow(version(name, v), red({})))).toBe("stopped: checks still failing after the CI fixes");
    expect(question(world)).toEqual([]);
    expect(labelled(world)).toBe(true);
    const disputed: Scenario = { checkRuns: ["failing"], checkFix: [{ outcome: "disputed", notes: NOTES }] };
    expect(await stopReason(runWorkflow(version(name, v), disputed))).toBe("stopped: rework disputed a failing check");
    expect(question(world)).toEqual([]);
    expect(labelled(world)).toBe(true);
  });
});

// #144's conflict agent ended its turn with its check still queued, and the workflow took that as its answer. A brief
// alone cannot prevent it: `t3_background_wait` returns at once, so the step itself has to wait for the wake (`quiet`).
/** Claude stops a background command after 7,200,000 ms and wakes the agent: no command it waits for runs longer. */
const LONGEST_COMMAND = 2 * 3_600_000;

describe("an agent that ends its turn while its check runs", () => {
  // Between them these reach every agent a review run can start; `roles` are those that wait for commands.
  const REACHING: [string, Scenario, string[]][] = [
    ["a review rework", { verdicts: ["fail", "pass"] }, ["rework"]],
    ["an inventory repair", { verdicts: ["fail", "pass"], checks: [incomplete(), { ok: true }] }, ["rework", "rework inventory"]],
    [
      "a rework a human insisted on",
      { verdicts: ["fail", "pass"], rework: [DISPUTED], answers: { "disputed-1": { choice: "rework", reason: "do it" } } },
      ["rework"],
    ],
    ["a CI fix", { failingChecksOnce: true }, ["rework"]],
    ["a rework from the merge question", { answers: { "ask-merge-1": { choice: "rework", reason: "rename it" } } }, ["rework"]],
    ["a PR body fix", { bodyFailsOnce: true }, ["light rework"]],
    ["a conflict before ready", { conflicting: ["pre-ready-mergeable"] }, ["light rework"]],
    ["a conflict after CI", { conflicting: ["pass-1-mergeable"] }, ["light rework"]],
    ["a conflict at the merge", { conflicting: ["merge-1-mergeable"] }, ["light rework"]],
  ];

  describe.each(CURRENT)("%s v%i", (name, v) => {
    test.each(REACHING)("%s is not asked for a result before its command finishes", async (_what, scenario, roles) => {
      const w = await runWorkflow(version(name, v), { ...scenario, commandMs: LONGEST_COMMAND });
      expect(w.askedEarly).toEqual([]);
      for (const role of roles) expect(w.yielded.join(", ")).toContain(role.split(" ")[0]);
      expect(w.yielded.length).toBeGreaterThan(0);
      expect(w.sent.at(-1)).toBe("merged");
    });
  });

  test.each(NAMES)("%s: the reviewer and the risk agent are told to stay in their turn, not to yield", async (name) => {
    const w = await runWorkflow(newest(name), {});
    expect(w.briefs.length).toBeGreaterThan(1);
    for (const brief of w.briefs) {
      expect(brief).toContain("Run every command in the foreground");
      expect(brief).not.toContain("t3_background_wait");
    }
  });

  const AGENTS_DIR = join(factoryDir, "agents");
  const frontmatter = (agent: string) => {
    const head = /^---\n([\s\S]*?)\n---/.exec(readFileSync(join(AGENTS_DIR, agent, "agent.md"), "utf8"))![1];
    return Object.fromEntries(head.split("\n").map((line) => line.split(": "))) as Record<string, string>;
  };
  const AGENTS = readdirSync(AGENTS_DIR).sort();
  const text = (agent: string) => readFileSync(join(AGENTS_DIR, agent, "agent.md"), "utf8");
  /** An agent that runs the full check or pushes (which runs it) has a command that can outlast its turn. */
  const runsLongCommands = (agent: string) => /bun run check:quick`|wip-branch\.ts push/.test(text(agent));
  const WAITING = AGENTS.filter(runsLongCommands);

  test("the agents that run long commands are these", () => {
    expect(WAITING).toEqual(["implementer", "rework", "rework-human", "rework-inventory", "rework-light"]);
  });

  test.each(WAITING)("%s waits for the longest command, on Claude, within a timeout that leaves an hour of work around it", (agent) => {
    const meta = frontmatter(agent);
    expect(meta.instance).toBe("claudeAgent");
    expect(duration(meta.quiet)).toBeGreaterThanOrEqual(LONGEST_COMMAND);
    expect(duration(meta.timeout)).toBeGreaterThanOrEqual(duration(meta.quiet) + 3_600_000);
  });

  test.each(AGENTS.filter((agent) => !runsLongCommands(agent)))(
    "%s has no quiet period and runs its commands in the foreground",
    (agent) => {
      expect(frontmatter(agent).quiet).toBeUndefined();
    },
  );
});

// A conflict agent that stops early leaves the PR branch checked out, often mid-merge, in its own worktree. The next one
// runs the commands of its brief in a fresh worktree, as T3 starts it, against real Git.
describe("a conflict agent after an earlier attempt", () => {
  const BRANCH = "factory/issue-7-thing";
  const FAKE_GH = `#!/bin/sh
case "$1 $2" in
  "pr view") echo "$FAKE_BRANCH" ;;
  "pr checkout") git checkout "$FAKE_BRANCH" ;;
  *) exit 1 ;;
esac
`;

  function repo() {
    const dir = mkdtempSync(join(tmpdir(), "tt-conflict-"));
    // Hooks export GIT_DIR and friends; the fixture must not inherit them.
    const env = {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_EDITOR: "true",
      FAKE_BRANCH: BRANCH,
      PATH: `${dir}:${process.env.PATH}`,
    };
    const sh = (cwd: string, command: string) => {
      const result = Bun.spawnSync(["sh", "-c", command], { cwd, stdout: "pipe", stderr: "pipe", env });
      return { ok: result.exitCode === 0, out: result.stdout.toString().trim(), err: result.stderr.toString() };
    };
    const run = (cwd: string, command: string) => {
      const result = sh(cwd, command);
      if (!result.ok) throw new Error(`${command}: ${result.err}${result.out}`);
      return result.out;
    };
    writeFileSync(join(dir, "gh"), FAKE_GH);
    chmodSync(join(dir, "gh"), 0o755);
    const origin = join(dir, "origin.git");
    const root = join(dir, "root");
    run(dir, `git init -q --bare -b main ${origin} && git clone -q ${origin} ${root}`);
    const commit = (cwd: string, file: string, text: string) => {
      writeFileSync(join(cwd, file), text);
      run(cwd, `git add -A && git commit -qm change`);
    };
    commit(root, "a.txt", "base\n");
    run(root, `git push -q origin HEAD:main && git checkout -q -b ${BRANCH}`);
    commit(root, "a.txt", "branch\n");
    run(root, `git push -q origin ${BRANCH} && git checkout -q main`);
    commit(root, "a.txt", "main\n");
    run(root, `git push -q origin main`);
    const worktree = (name: string, ref: string) => {
      const path = join(dir, name);
      run(root, `git worktree add -q ${path} ${ref}`);
      return path;
    };
    /** Someone else moves the PR head on GitHub. */
    const pushToBranch = () => {
      const other = join(dir, "other");
      run(dir, `git clone -q -b ${BRANCH} ${origin} ${other}`);
      commit(other, "b.txt", "pushed meanwhile\n");
      run(other, `git push -q origin ${BRANCH}`);
    };
    return { dir, root, origin, sh, run, worktree, pushToBranch, commit };
  }
  type Repo = ReturnType<typeof repo>;

  /** What the first attempt left in its worktree, which holds the branch unless it says otherwise. */
  const LEFT: [string, (r: Repo, first: string) => void][] = [
    ["a half-made merge", (r, first) => expect(r.sh(first, "git merge origin/main").ok).toBe(false)],
    [
      "a merge it committed but never pushed",
      (r, first) => {
        r.sh(first, "git merge origin/main");
        r.commit(first, "a.txt", "half resolved\n");
      },
    ],
    ["edits with no merge", (_r, first) => writeFileSync(join(first, "a.txt"), "edited\n")],
    ["a stopped rebase", (r, first) => expect(r.sh(first, "git rebase origin/main").ok).toBe(false)],
    ["nothing, its worktree removed", (r, first) => void r.run(r.root, `git worktree remove ${first}`)],
  ];

  /** The commands of the brief's checkout step: its shell block, else the `gh pr checkout` it names. */
  const checkoutCommands = (brief: string) => {
    const step =
      brief.split("Check out the PR's current head")[1]?.split(/^2\. /m)[0] ?? brief.split("Check out the PR branch")[1].split(/^2\. /m)[0];
    const block = /```bash\n([\s\S]*?)```/.exec(step);
    if (!block) return [...step.matchAll(/`(gh pr checkout)`/g)].map((m) => `${m[1]} 1`);
    return block[1]
      .split("\n")
      .map((line) => line.replace(/\s+#.*$/, "").trim())
      .filter(Boolean);
  };
  const pushCommand = (brief: string) => /`(git push [^`]*)`/.exec(brief)?.[1] ?? "git push";

  function freshAttempt(brief: string, leave: (r: Repo, first: string) => void) {
    const r = repo();
    try {
      const first = r.worktree("first", BRANCH);
      leave(r, first);
      const state = () => (readdirSync(r.dir).includes("first") ? r.run(first, "git rev-parse HEAD && git status") : "removed");
      const before = state();
      r.pushToBranch();
      const second = r.worktree("second", "--detach origin/main");
      let branch = "";
      for (const [index, command] of checkoutCommands(brief).entries()) {
        const out = r.run(second, command.replaceAll("<branch>", branch));
        if (index === 0) branch = out;
      }
      const head = () => r.run(r.origin, `git rev-parse ${BRANCH}`);
      expect(r.run(second, "git rev-parse HEAD")).toBe(head());
      expect(r.run(second, "git status --porcelain")).toBe("");
      expect(r.sh(second, "git merge origin/main").ok).toBe(false);
      r.commit(second, "a.txt", "branch and main\n");
      r.run(second, pushCommand(brief).replaceAll("<branch>", branch));
      expect(head()).toBe(r.run(second, "git rev-parse HEAD"));
      expect(state()).toBe(before);
    } finally {
      rmSync(r.dir, { recursive: true, force: true });
    }
  }

  /** The second conflict agent's brief, by each way there is a second one. */
  const retryBrief = async (name: string, tag: string, outcome: "unfinished" | "disputed") => {
    const w = await runWorkflow(newest(name), {
      conflicting: [`${tag}-mergeable`],
      conflictFix: [{ outcome, notes: "left mid-merge" }],
      answers: { [`${tag}-conflict-question`]: { choice: "retry" } },
    });
    const briefs = w.briefs.filter((b) => roleOf(b) === "light rework");
    expect(briefs).toHaveLength(2);
    return { first: briefs[0], second: briefs[1] };
  };

  const PATHS = NAMES.flatMap((name) =>
    ["pre-ready", "pass-1", "merge-1"].flatMap((tag) =>
      (["unfinished", "disputed"] as const).map((outcome) => [name, tag, outcome] as const),
    ),
  );

  test.each(PATHS)(
    "%s %s after %s: the retry merges and pushes from the remote head, leaving the old checkout alone",
    async (name, tag, outcome) => {
      const { first, second } = await retryBrief(name, tag, outcome);
      for (const brief of [first, second]) freshAttempt(brief, LEFT[0][1]);
    },
    60_000,
  );

  test.each(LEFT.slice(1))(
    "the same when the first attempt left %s",
    async (_what, leave) => {
      freshAttempt((await retryBrief("tt-review", "merge-1", "unfinished")).second, leave);
    },
    60_000,
  );
  // Every agent that pushes to a PR branch starts the same way, whichever step starts it: rework, the one a human insisted
  // on, the inventory agent and the light one.
  test("every agent that pushes to the PR branch starts from the remote head in its own checkout", async () => {
    const scenarios: Scenario[] = [
      { verdicts: ["fail", "pass"] },
      { verdicts: ["fail", "pass"], checks: [incomplete(), { ok: true }] },
      { verdicts: ["fail", "pass"], rework: [DISPUTED], answers: { "disputed-1": { choice: "rework", reason: "do it" } } },
      { bodyFailsOnce: true },
    ];
    const kinds = new Map<string, string>();
    for (const scenario of scenarios) {
      const w = await runWorkflow(newest("tt-review"), scenario);
      for (const brief of w.briefs) {
        const role = roleOf(brief);
        if (role === "review" || role === "risk") continue;
        kinds.set(`${role}${brief.includes("Break your own fix") ? "" : " (short)"}`, brief);
      }
    }
    expect([...kinds.keys()].sort()).toEqual(["inventory (short)", "light rework (short)", "rework", "rework (short)"]);
    for (const brief of kinds.values()) {
      expect(brief).not.toContain("gh pr checkout");
      freshAttempt(brief, LEFT[0][1]);
    }
  }, 120_000);
});
