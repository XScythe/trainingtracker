// Drives the newest tt-dispatch on a scripted fake T3 runtime and checks how many tickets it starts at a pinned
// cap: active implement runs plus the live implementer threads no run stands for, and none without a census.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { factoryDir, readConfig } from "./lib";

const WORKFLOW_FILE = join(factoryDir, "workflows", "trainingtracker-factory.ts");
// The tests pin their own cap and feed it through the config step, so they hold whatever factory.json says today.
const CAP = 2;

type Body = (payload: unknown) => Eff;
type Registered = { name: string; version: number; body: Body };

// A minimal stand-in for Effect: `yield*` hands the value to the driver, which runs it.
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

type Scenario = {
  /** Implement runs that have not ended. */
  active: number;
  /** What live-implementers.ts printed. */
  census: unknown;
  ready?: number;
  /** What the usage-limit gate read: "" when no limit is in force. */
  limited?: string;
};
let scenario: Scenario;
let steps: string[] = [];

const T3Fake = {
  workflow: (name: string, options: { version: number }, body: Body) => {
    loading.push({ name, version: options.version, body });
    return { name, version: options.version };
  },
  step: (name: string, _options: unknown, _effect: Eff) =>
    new Eff(() => {
      steps.push(name);
      if (name === "paused") return false;
      if (name === "limited") return scenario.limited ?? "";
      if (name === "config") {
        const config = readConfig();
        return JSON.stringify({ ...config, throttle: { ...config.throttle, maxParallelImplementations: CAP } });
      }
      if (name === "active") return scenario.active;
      if (name === "live") return JSON.stringify(scenario.census);
      if (name === "ready")
        return JSON.stringify(Array.from({ length: scenario.ready ?? 5 }, (_, i) => ({ number: i + 1, url: `u${i + 1}`, title: "t" })));
      if (name.startsWith("start-")) return "run";
      throw new Error(`unexpected step ${name}`);
    }),
  skip: (reason: string) =>
    new Eff(() => {
      throw new Error(`skipped: ${reason}`);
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

let loading: Registered[] = [];
const restoreLoad = install();
const savedProject = process.env.TT_PROJECT;
process.env.TT_PROJECT = join(factoryDir, "..");
try {
  await import(`${WORKFLOW_FILE}?dispatch=${Date.now()}`);
} finally {
  restoreLoad();
  if (savedProject === undefined) delete process.env.TT_PROJECT;
  else process.env.TT_PROJECT = savedProject;
}
const dispatches = loading.filter((w) => w.name === "tt-dispatch").sort((a, b) => b.version - a.version);

/** What the dispatch did: the tickets it started, or why it skipped. */
async function dispatch(next: Scenario, version = dispatches[0]): Promise<{ started: number[]; skipped?: string }> {
  scenario = next;
  steps = [];
  const restore = install();
  try {
    const result = (await drive(version.body({})[Symbol.iterator]())) as { started: number[] };
    return { started: result.started };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.startsWith("skipped: ")) throw error;
    return { started: [], skipped: message.slice("skipped: ".length) };
  } finally {
    restore();
  }
}
const census = (unrepresented: number) => ({ live: unrepresented, unrepresented, reaped: [], unstopped: [] });

describe("the newest tt-dispatch at the configured cap", () => {
  test("the cap under test is two", () => expect(CAP).toBe(2));

  // The full table: active implement runs (0..2) × live implementer threads no run stands for (0..2).
  // A thread a run owns is counted by that run, so it is not in `unrepresented`.
  const table = [0, 1, 2].flatMap((active) => [0, 1, 2].map((unowned) => ({ active, unowned })));
  test.each(table)("$active active run(s) + $unowned unowned live thread(s) start tickets up to the cap", async ({ active, unowned }) => {
    const result = await dispatch({ active, census: census(unowned) });
    expect(result.started).toHaveLength(Math.max(0, CAP - active - unowned));
  });

  test("a run that has no thread yet and an unowned live thread use both slots (the case max(active, live) let through)", async () => {
    const result = await dispatch({ active: 1, census: census(1) });
    expect(result.started).toEqual([]);
    expect(result.skipped).toBe("2 implementation(s) in flight");
  });

  test("a recorded usage limit starts nothing, before any census", async () => {
    const result = await dispatch({ active: 0, census: census(0), limited: "Claude usage limit until 2026-12-06T12:50:00.000Z" });
    expect(result).toEqual({ started: [], skipped: "Claude usage limit until 2026-12-06T12:50:00.000Z" });
    expect(steps).not.toContain("live");
  });

  test("a run that owns its live thread counts once", async () => {
    // live=1 and the run owns it: unrepresented is 0, so one slot is left.
    expect((await dispatch({ active: 1, census: { live: 1, unrepresented: 0, reaped: [], unstopped: [] } })).started).toHaveLength(1);
  });

  test.each([
    ["a failed listing (null counts)", { live: null, unrepresented: null, reaped: [], unstopped: [], error: "`t3 thread list` failed" }],
    ["a census without a count", { reaped: [] }],
    ["a count that is not a number", { live: "0", unrepresented: "0" }],
    ["an empty object", {}],
  ])("%s starts nothing, even with no run active", async (_label, bad) => {
    const result = await dispatch({ active: 0, census: bad });
    expect(result.started).toEqual([]);
    expect(result.skipped).toContain("census unavailable");
    expect(steps).not.toContain("ready");
    expect(steps.some((s) => s.startsWith("start-"))).toBe(false);
  });

  test("tickets are not picked when the census says the cap is used", async () => {
    await dispatch({ active: 0, census: census(2) });
    expect(steps).not.toContain("ready");
  });

  test("the older versions that never ran the census still count only runs", async () => {
    const v3 = dispatches.find((w) => w.version === 3)!;
    const result = await dispatch({ active: 1, census: "never read" }, v3);
    expect(result.started).toHaveLength(1);
    expect(steps).not.toContain("live");
  });
});
