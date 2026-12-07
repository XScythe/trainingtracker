// Drives the newest tt-review and tt-rereview on a scripted fake T3 runtime, from the first review to the merge question,
// and checks what the rework inventory does to the people and agents downstream: the briefs the rework, the inventory
// retry, the CI rework and every reviewer round are given, the commands the checker is run with, and what the merge
// question says. The agent briefs are the real files, rendered by the workflow's own loader.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { factoryDir, readConfig } from "./lib";

const WORKFLOW_FILE = join(factoryDir, "workflows", "trainingtracker-factory.ts");
const ROOT = join(factoryDir, "..");
const CHECKER = join(ROOT, "factory", "scripts", "rework-inventory.ts");
const PR_URL = "https://github.com/XScythe/trainingtracker/pull/1";

type Body = (payload: { url: string; title: string }) => Eff;
type Registered = { name: string; version: number; body: Body };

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
  retry?: Outcome;
  maxRounds?: number;
  answers?: Record<string, { choice: string; reason?: string }>;
  failingChecksOnce?: boolean;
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
  checkCalls = 0;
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
  get checks() {
    return this.events.filter((e) => e.name.startsWith("inventory-check-"));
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
  if (name.endsWith("-mergeable")) return "MERGEABLE";
  if (name.startsWith("checklist-")) return JSON.stringify({ eligible: false, changedLines: 2, deletedFiles: 0, guardProblems: [] });
  if (name.startsWith("list-failing-")) return "check: https://example.com";
  if (/^(do-merge|auto-merge)-\d+$/.test(name)) return undefined;
  if (/^(ruling|dispute-hold-label|insisted-dispute-label)-\d+$/.test(name)) return "ok";
  if (["to-draft", "make-draft", "unescalate", "mark-ready", "sync-and-deploy", "dispatch-next"].includes(name)) return "ok";
  throw new Error(`unexpected step ${name}`);
};

const agentResult = (name: string, options: { brief?: string }): unknown => {
  const { scenario } = world;
  world.events.push({ kind: "agent", name, brief: options.brief });
  const round = Number(/\d+/.exec(name)?.[0]);
  if (/^review-\d+$/.test(name)) {
    const verdict = scenario.verdicts?.[round - 1] ?? "pass";
    return { value: { verdict, findings: verdict === "fail" ? (scenario.findings ?? FINDINGS) : [] } };
  }
  if (/^rework-\d+$/.test(name)) return { value: { notes: "", ...(scenario.rework?.[round - 1] ?? { outcome: "fixed" }) } };
  if (name.startsWith("inventory-fix-")) return { value: { notes: "", ...(scenario.retry ?? { outcome: "fixed" }) } };
  if (/^risk-\d+$/.test(name)) return { value: { level: "low" } };
  if (name.startsWith("check-fix-") || name.startsWith("insisted-rework-")) {
    world.ciFailed = false;
    return { value: { outcome: "fixed", notes: "" } };
  }
  throw new Error(`unexpected agent ${name}`);
};

const askResult = (name: string, options: { title: string; choices?: string[]; data?: Record<string, unknown> }) => {
  world.events.push({ kind: "ask", name, title: options.title, choices: options.choices, data: options.data });
  return some(world.scenario.answers?.[name] ?? { choice: "merge" });
};
const waitResult = (name: string) => {
  world.events.push({ kind: "step", name });
  const failing = world.scenario.failingChecksOnce === true && name === "await-checks-1";
  if (failing) world.ciFailed = true;
  return some({ state: "open", checks: failing ? "failing" : "passing" });
};

const T3Fake = {
  workflow: (name: string, options: { version: number }, body: Body) => {
    loading.push({ name, version: options.version, body });
    return { name, version: options.version };
  },
  step: (name: string, _options: unknown, effect: Eff) => new Eff(() => stepResult(name, effect)),
  agent: Object.assign((name: string, options: { brief?: string }) => new Eff(() => agentResult(name, options)), {
    try: (name: string, options: { brief?: string }) => new Eff(() => agentResult(name, options)),
  }),
  ask: (name: string, options: { title: string; choices?: string[]; data?: Record<string, unknown> }) =>
    new Eff(() => askResult(name, options)),
  sleep: () => new Eff(() => undefined),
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
  for (const name of ["Schema", "Duration", "Schedule"]) globals[name] = anything;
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
      expect(w.checks).toHaveLength(2);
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
      expect(w.checks).toHaveLength(2);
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
      expect(w.checks).toHaveLength(2);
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
      expect(w.checks).toHaveLength(1);
      expect(w.has("review-2")).toBe(false);
      expect(w.mergeQuestion).not.toContain("inventory");
    });

    test("an incomplete one, a disputed retry or a retry that fixed nothing is named there", async () => {
      for (const retry of [{ outcome: "fixed" as const }, { outcome: "disputed" as const, notes: "no" }]) {
        const w = await runWorkflow(newest(name), { size: LIGHT, verdicts: ["fail"], checks: [incomplete(), incomplete()], retry });
        expect(w.checks).toHaveLength(2);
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
    expect(w.has("inventory-key-1")).toBe(false);
    expect(w.checks).toHaveLength(0);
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
    expect(w.checks).toHaveLength(0);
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
    expect(w.checks).toHaveLength(0);
  });
});

describe("older versions", () => {
  test.each(NAMES.map((name) => [name, name === "tt-review" ? 9 : 8] as const))(
    "%s v%i: the brief, the scope and the steps are as before",
    async (name, v) => {
      const w = await runWorkflow(version(name, v), { ...FAIL_THEN_PASS, checks: [incomplete()] });
      expect(w.checks).toHaveLength(0);
      expect(w.has("inventory-key-1")).toBe(false);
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
    const ask = w.find("disputed-1")!;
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
    expect(w.has("ruling-1")).toBe(true);
    expect(w.has("insisted-rework-1")).toBe(false);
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
    expect(w.has("ruling-1")).toBe(false);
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
    expect(w.find("disputed-1")!.choices).toEqual(["rework", "skip-review", "hold"]);
  });
});
