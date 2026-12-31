// Drives the newest tt-review and tt-rereview (the docs fast path) on a scripted fake T3 runtime, from the PR's sizing to its
// merge. Each scenario moves the head at one of the five places a head can change after sizing, and checks that the
// merge question is always about a head that was either sized docs only (risk "unrated") or reviewed and risk-rated.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { factoryDir, readConfig } from "./lib";

const WORKFLOW_FILE = join(factoryDir, "workflows", "trainingtracker-factory.ts");

type Body = (payload: { url: string; title: string }) => Eff;
type Registered = { name: string; version: number; body: Body };

class Eff {
  constructor(readonly run: () => unknown) {}
  pipe(...fns: ((e: Eff) => Eff)[]): Eff {
    return fns.reduce<Eff>((e, f) => f(e), this);
  }
  *[Symbol.iterator](): Generator<Eff, unknown, unknown> {
    return yield this;
  }
}
const drive = (gen: Generator<unknown, unknown, unknown>) => {
  let next = gen.next();
  while (!next.done) next = gen.next((next.value as Eff).run());
  return next.value;
};
const inert = new Eff(() => {
  throw new Error("the fake runtime never runs a step's own effect");
});
const anything: unknown = new Proxy(function () {}, {
  get: (_target, key) => (key === Symbol.toPrimitive ? () => "stub" : key === "pipe" ? () => inert : anything),
  apply: () => anything,
});
const some = (value: unknown) => ({ isSome: true, value });

// Where a scenario moves the head to a code (non-docs) commit.
type Move = "pre-ready conflict" | "red CI rework" | "conflict during checks" | "conflict at the merge answer" | "human feedback";
type Event = { kind: string; name: string; head: string; title?: string; data?: Record<string, unknown> };

class World {
  head = "docs-1";
  events: Event[] = [];
  lastDocsHead = "";
  constructor(
    readonly move: Move | null,
    readonly next = "code-2",
  ) {}
  isDocs = (head: string) => head.startsWith("docs-");
  push() {
    this.head = this.next;
  }
  size() {
    const docsOnly = this.isDocs(this.head);
    return { light: true, docsOnly, reason: docsOnly ? "docs only" : "12 changed lines", head: this.head };
  }
  log(kind: string, name: string, extra: Partial<Event> = {}) {
    this.events.push({ kind, name, head: this.head, ...extra });
  }
}
let world: World;
const spec = { brief: "b", instance: "i", model: "m", runtimeMode: "full-access", workspace: "worktree", timeout: "1 hour" };

const stepResult = (name: string): unknown => {
  world.log("step", name);
  if (name === "config") return JSON.stringify(readConfig());
  if (name === "pr-size" || /^docs-size-\d+$/.test(name)) {
    const size = world.size();
    if (name.startsWith("docs-size")) world.lastDocsHead = size.docsOnly ? size.head : "";
    return JSON.stringify(size);
  }
  if (name.startsWith("body-check-")) return JSON.stringify({ ok: true, problems: [] });
  if (name.startsWith("paused-")) return false;
  if (name.startsWith("reviewer-gate")) return JSON.stringify({ choice: "sol", by: "size", reason: "12 lines" });
  if (name.startsWith("reviewer-chosen")) return JSON.stringify({ choice: "sol", by: "size", reason: "12 lines" });
  if (name.startsWith("load-") || name.endsWith("-conflict-brief")) return spec;
  if (name.endsWith("-mergeable")) {
    const tag = name.slice(0, -"-mergeable".length);
    const conflicts =
      (world.move === "pre-ready conflict" && tag === "pre-ready") ||
      (world.move === "conflict during checks" && tag === "pass-1") ||
      (world.move === "conflict at the merge answer" && tag === "merge-1");
    return conflicts && world.isDocs(world.head) ? "CONFLICTING" : "MERGEABLE";
  }
  // merge-main.ts leaves every conflict to the agent here: the head moves only where a scenario says.
  if (name.endsWith("-merge-main")) return JSON.stringify({ outcome: "left", resolved: [], left: ["docs/a.md"] });
  // pr-edits.ts never finds the edits unchanged, so a code head always gets its own risk agent.
  if (name.startsWith("pr-edits-")) return JSON.stringify({ base: "base", head: world.head, same: false });
  if (name.startsWith("checklist-")) return JSON.stringify({ eligible: true, changedLines: 2, deletedFiles: 0, guardProblems: [] });
  if (name.startsWith("list-failing-")) return "check: https://example.com";
  if (/^docs-merge-\d+$/.test(name)) return world.head === world.lastDocsHead ? "merged" : "moved";
  if (/^(do-merge|auto-merge)-\d+$/.test(name)) return undefined;
  if (["to-draft", "make-draft", "unescalate", "mark-ready", "sync-and-deploy", "dispatch-next"].includes(name)) return "ok";
  if (name.startsWith("reviewed-head-") || name.startsWith("feedback-comment-")) return "ok";
  throw new Error(`unexpected step ${name}`);
};
const agentResult = (name: string): unknown => {
  world.log("agent", name);
  if (/^review-\d+/.test(name)) return { value: { verdict: "pass", findings: [] } };
  if (/^risk-\d+$/.test(name)) return { value: { level: "low" } };
  if (name.endsWith("-conflict-fix")) {
    world.push();
    return { value: { outcome: "fixed", notes: "" } };
  }
  if (name.startsWith("check-fix-") || name.startsWith("feedback-rework-")) {
    world.push();
    return { value: { outcome: "fixed", notes: "" } };
  }
  throw new Error(`unexpected agent ${name}`);
};
const waitResult = (name: string) => {
  world.log("wait", name);
  const failing = world.move === "red CI rework" && name === "await-checks-1";
  return some({ state: "open", checks: failing ? "failing" : "passing" });
};
const askResult = (name: string, options: { title: string; data: Record<string, unknown> }) => {
  world.log("ask", name, { title: options.title, data: options.data });
  const asks = world.events.filter((e) => e.kind === "ask").length;
  if (world.move === "human feedback" && asks === 1) return some({ choice: "rework", reason: "add a code example" });
  return some({ choice: "merge" });
};

const T3Fake = {
  workflow: (name: string, options: { version: number }, body: Body) => {
    loading.push({ name, version: options.version, body });
    return { name, version: options.version };
  },
  step: (name: string) => new Eff(() => stepResult(name)),
  agent: Object.assign((name: string) => new Eff(() => agentResult(name)), { try: (name: string) => new Eff(() => agentResult(name)) }),
  // v13+ runs each review agent holding a pool place; the place itself is not what this file checks.
  within: (_pool: string, _options: unknown, effect: Eff) => effect,
  ask: (name: string, options: { title: string; data: Record<string, unknown> }) => new Eff(() => askResult(name, options)),
  sleep: (name: string) => new Eff(() => world.log("sleep", name)),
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
  map: (fn: (value: unknown) => unknown) => (e: Eff) => new Eff(() => fn(e.run())),
  try: () => inert,
  tryPromise: () => inert,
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

const loading: Registered[] = [];
const restoreLoad = installFakes();
try {
  await import(`${WORKFLOW_FILE}?fastpath=${Date.now()}`);
} finally {
  restoreLoad();
}
const registered = loading;
const newest = (name: string) => registered.filter((w) => w.name === name).sort((a, b) => b.version - a.version)[0];
const fastPath = [newest("tt-review"), newest("tt-rereview")];

function runScenario(w: Registered, next: World): { result: unknown; world: World } {
  world = next;
  const restore = installFakes();
  try {
    const result = drive(w.body({ url: "https://github.com/XScythe/trainingtracker/pull/1", title: "t" })[Symbol.iterator]());
    return { result, world };
  } finally {
    restore();
  }
}

/** Every merge question about a code head comes after a review and a risk agent ran on that head. */
function checkQuestions(events: Event[]) {
  const asks = events.filter((e) => e.kind === "ask");
  expect(asks.length).toBeGreaterThan(0); // internals-ok: predates the step-trail rule
  for (const ask of asks) {
    const before = events.slice(0, events.indexOf(ask)).filter((e) => e.head === ask.head && e.kind === "agent");
    if (ask.head.startsWith("docs-")) {
      expect({ head: ask.head, risk: ask.data?.risk }).toEqual({ head: ask.head, risk: "unrated" });
      expect(ask.title).toContain("risk unrated");
      expect(ask.title).not.toContain("risk low");
    } else {
      expect({ head: ask.head, reviewed: before.some((e) => /^review-\d+/.test(e.name)) }).toEqual({ head: ask.head, reviewed: true }); // internals-ok: predates the step-trail rule
      expect({ head: ask.head, rated: before.some((e) => /^risk-\d+$/.test(e.name)) }).toEqual({ head: ask.head, rated: true }); // internals-ok: predates the step-trail rule
      expect(ask.data?.risk).toBe("low");
      expect(ask.title).not.toContain("unrated");
    }
  }
}

describe("docs fast path", () => {
  test("both workflows are registered", () => {
    expect(fastPath.every(Boolean)).toBe(true);
  });

  for (const w of fastPath) {
    const label = `${w.name}@${w.version}`;

    test(`${label}: a docs-only PR on green CI is unrated in the title, the question data and the merge result`, () => {
      const { result, world: wd } = runScenario(w, new World(null));
      expect(result).toEqual({ merged: "human", risk: "unrated" });
      const asks = wd.events.filter((e) => e.kind === "ask");
      expect(asks).toHaveLength(1); // internals-ok: predates the step-trail rule
      expect(asks[0].title).toContain("risk unrated");
      expect(asks[0].title).not.toContain("risk low");
      expect(asks[0].data).toMatchObject({ risk: "unrated", head: "docs-1" });
      expect(wd.events.some((e) => e.kind === "agent")).toBe(false); // internals-ok: predates the step-trail rule
      expect(wd.events.some((e) => e.name === "docs-merge-1")).toBe(true); // internals-ok: predates the step-trail rule
      expect(wd.events.some((e) => e.name.startsWith("do-merge"))).toBe(false); // internals-ok: predates the step-trail rule
      expect(wd.events.some((e) => e.name === "sync-and-deploy")).toBe(true); // internals-ok: predates the step-trail rule
    });

    for (const move of [
      "pre-ready conflict",
      "red CI rework",
      "conflict during checks",
      "conflict at the merge answer",
      "human feedback",
    ] as Move[]) {
      test(`${label}: ${move} that pushes a code head sends it through review and risk before the merge question`, () => {
        const { result, world: wd } = runScenario(w, new World(move));
        checkQuestions(wd.events);
        expect(result).toEqual({ merged: "human", risk: "low" });
        // The code head was merged through the ordinary merge, never the docs-only one.
        const merge = wd.events.find((e) => /^(do-merge|docs-merge)-\d+$/.test(e.name))!;
        expect({ name: merge.name.replace(/\d+$/, "N"), head: merge.head }).toEqual({ name: "do-merge-N", head: "code-2" });
      });

      test(`${label}: ${move} that pushes another docs head stays unrated and unreviewed`, () => {
        const { result, world: wd } = runScenario(w, new World(move, "docs-2"));
        checkQuestions(wd.events);
        expect(result).toEqual({ merged: "human", risk: "unrated" });
        expect(wd.events.some((e) => e.kind === "agent" && /^(review|risk)-/.test(e.name))).toBe(false); // internals-ok: predates the step-trail rule
      });
    }

    test(`${label}: a push between the question and the merge is caught by the head match and sized again`, () => {
      const wd = new World(null);
      let pushed = false;
      // The head moves to code right after the human answers: docs-merge refuses, the next pass reviews it.
      const original = wd.log.bind(wd);
      wd.log = (kind, name, extra) => {
        original(kind, name, extra);
        if (kind === "ask" && !pushed) {
          pushed = true;
          wd.push();
        }
      };
      const { result } = runScenario(w, wd);
      // ask-merge-1 was about docs-1 when asked; the head moved after the answer.
      checkQuestions(wd.events.filter((e) => e.kind !== "ask" || e.name !== "ask-merge-1"));
      expect(wd.events.find((e) => e.name === "docs-merge-1")).toBeDefined(); // internals-ok: predates the step-trail rule
      expect(result).toEqual({ merged: "human", risk: "low" });
    });
  }
});
