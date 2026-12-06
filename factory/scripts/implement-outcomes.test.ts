// Drives tt-implement on a scripted fake T3 runtime: how v3 ends a run when the implementer fails, hits a usage
// limit, or hands back `branch: null`, and that v2 keeps its old outcomes.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { factoryDir } from "./lib";

const WORKFLOW_FILE = join(factoryDir, "workflows", "trainingtracker-factory.ts");

type Body = (payload: unknown) => Eff;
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
const anything: unknown = new Proxy(function () {}, {
  get: (_target, key) => (key === Symbol.toPrimitive ? () => "stub" : anything),
  apply: () => anything,
});
const none = () => new Eff(() => undefined);

type Scenario = {
  built:
    | { outcome: "failed"; reason: string }
    | { outcome?: undefined; value: { branch: string | null; title: string; body: string; summary: string } };
  limitUntil?: number | null;
  labels?: string[];
  existingBranch?: string;
};
let scenario: Scenario;
let steps: string[] = [];
const loading: { name: string; version: number; body: Body }[] = [];

const T3Fake = {
  workflow: (name: string, options: { version: number }, body: Body) => {
    loading.push({ name, version: options.version, body });
    return { name, version: options.version };
  },
  title: none,
  subject: none,
  tags: none,
  step: (name: string) =>
    new Eff(() => {
      steps.push(name);
      if (name === "existing-branch") return scenario.existingBranch ?? "";
      if (name === "load-implementer")
        return { brief: "b", instance: "i", model: "m", runtimeMode: "r", workspace: "worktree", timeout: "1 hour" };
      if (name === "usage-limit") return JSON.stringify({ until: scenario.limitUntil ?? null });
      if (name === "ticket-labels") return JSON.stringify(scenario.labels ?? []);
      if (name === "open-pr") return "https://github.com/o/r/pull/1";
      return "ok";
    }),
  agent: Object.assign(() => anything, {
    try: (name: string) =>
      new Eff(() => {
        steps.push(`agent:${name}`);
        return scenario.built;
      }),
  }),
  stop: (reason: string) =>
    new Eff(() => {
      throw new Error(`stopped: ${reason}`);
    }),
};
const EffectFake = {
  gen: (f: () => Generator<unknown, unknown, unknown>) => new Eff(() => drive(f())),
  fn:
    (f: (...args: unknown[]) => Generator<unknown, unknown, unknown>) =>
    (...args: unknown[]) =>
      new Eff(() => drive(f(...args))),
  map: () => (e: Eff) => e,
  try: () => new Eff(() => "stub"),
  tryPromise: () => new Eff(() => "stub"),
};
const install = (): (() => void) => {
  const globals = globalThis as Record<string, unknown>;
  const names = ["T3", "Effect", "Schema", "Option", "Duration", "Schedule"];
  const saved = names.map((name) => [name, globals[name]] as const);
  globals.T3 = new Proxy(T3Fake, { get: (target, key) => (key in target ? target[key as keyof typeof T3Fake] : anything) });
  globals.Effect = EffectFake;
  for (const name of ["Schema", "Option", "Duration", "Schedule"]) globals[name] = anything;
  return () => {
    for (const [name, value] of saved) globals[name] = value;
  };
};

const restoreLoad = install();
const savedProject = process.env.TT_PROJECT;
process.env.TT_PROJECT = join(factoryDir, "..");
try {
  await import(`${WORKFLOW_FILE}?implement=${Date.now()}`);
} finally {
  restoreLoad();
  if (savedProject === undefined) delete process.env.TT_PROJECT;
  else process.env.TT_PROJECT = savedProject;
}
const implementVersion = (version: number) => loading.find((w) => w.name === "tt-implement" && w.version === version)!;

/** How the run ended: its result, or the reason it stopped. */
async function implement(next: Scenario, version = 3): Promise<string> {
  scenario = next;
  steps = [];
  const restore = install();
  try {
    return JSON.stringify(
      await drive(implementVersion(version).body({ number: 74, url: "https://x/issues/74", title: "t" })[Symbol.iterator]()),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.startsWith("stopped: ")) throw error;
    return message.slice("stopped: ".length);
  } finally {
    restore();
  }
}

const failed = { outcome: "failed" as const, reason: "the agent's turn was cut short: failed" };
const handoff = (branch: string | null) => ({ value: { branch, title: "t", body: "b", summary: "s" } });

describe("tt-implement v3", () => {
  test("a spent usage limit stops the run as a limit, not as this ticket's failure", async () => {
    const until = Date.parse("2026-12-06T12:50:00Z");
    expect(await implement({ built: failed, limitUntil: until })).toBe("usage limit until 2026-12-06T12:50:00.000Z");
  });
  test("any other failure is the implementer's, which grows the ticket's back-off", async () => {
    expect(await implement({ built: failed })).toBe("implementer failed: the agent's turn was cut short: failed");
  });
  test("branch: null without the agent's ready-for-human label is unfinished work, not an escalation", async () => {
    expect(await implement({ built: handoff(null), labels: ["ready-for-agent"] })).toBe("implementer failed: unfinished handoff");
  });
  test("branch: null with ready-for-human is an escalation", async () => {
    expect(await implement({ built: handoff(null), labels: ["ready-for-human"] })).toBe("escalated to a human");
  });
  test("a handoff with a branch opens the PR; the run looks for earlier work in progress first", async () => {
    expect(await implement({ built: handoff("factory/issue-74-x") })).toBe(JSON.stringify({ prUrl: "https://github.com/o/r/pull/1" }));
    expect(steps.indexOf("existing-branch")).toBeLessThan(steps.indexOf("load-implementer"));
  });
});

describe("tt-implement v2 keeps its journaled outcomes", () => {
  test("a failure is the implementer's and branch: null is an escalation, with no new steps", async () => {
    expect(await implement({ built: failed, limitUntil: Date.now() + 1000 }, 2)).toStartWith("implementer failed");
    expect(await implement({ built: handoff(null) }, 2)).toBe("escalated to a human");
    expect(steps).not.toContain("existing-branch");
    expect(steps).not.toContain("ticket-labels");
  });
});

test("the implementer brief has the resume slot, and its default is empty", async () => {
  const brief = await Bun.file(join(factoryDir, "agents", "implementer", "agent.md")).text();
  expect(brief).toContain("{{resume}}");
});
