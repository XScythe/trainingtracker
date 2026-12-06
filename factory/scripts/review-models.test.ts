// Runs the review bodies of factory/workflows/trainingtracker-factory.ts on a scripted fake T3 runtime and
// checks which model each review round gets, for every registered version and every config it can meet in a
// live deploy: the nightly job pulls factory.json before T3 reloads the workflow file, so the bodies already
// loaded read the new config, and replayed runs keep the config they journaled.
import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { factoryDir, readConfig } from "./lib";

const WORKFLOW_FILE = join(factoryDir, "workflows", "trainingtracker-factory.ts");

type Model = { instanceId?: unknown; model?: unknown };
type Body = (payload: { url: string; title: string }) => Eff;
type Registered = { name: string; version: number; body: Body };

// A minimal synchronous stand-in for Effect: `yield*` hands the value to the driver, which runs it.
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
// Ends a run on purpose once the rounds under test have been recorded.
class Ended extends Error {}

const anything: unknown = new Proxy(function () {}, {
  get: (_target, key) => (key === Symbol.toPrimitive ? () => "stub" : key === "pipe" ? () => inert : anything),
  apply: () => anything,
});

type Scenario = {
  config: unknown;
  size: { light: boolean; reason?: string };
  lastRound: number;
  /** What rework-inventory.ts prints, per check in order; the last answer repeats. Defaults to ok. */
  inventory?: boolean[];
};
let scenario: Scenario | undefined;
let models: Model[] = [];
/** Every step and agent name the run reached, in order. */
let trail: string[] = [];
let inventoryChecks = 0;

const agentMd = (name: string) => {
  const text = readFileSync(join(factoryDir, "agents", name, "agent.md"), "utf8");
  const meta: Record<string, string> = {};
  for (const line of /^---\n([\s\S]*?)\n---/.exec(text)![1].split("\n")) {
    const at = line.indexOf(":");
    if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return {
    brief: "brief",
    instance: meta.instance,
    model: meta.model,
    runtimeMode: "full-access",
    workspace: "worktree",
    timeout: "1 hour",
  };
};
const reviewer = agentMd("reviewer");

const stepResult = (name: string): unknown => {
  if (!scenario) throw new Error("no scenario");
  trail.push(name);
  if (name.startsWith("inventory-check-")) {
    const answers = scenario.inventory ?? [true];
    const ok = answers[Math.min(inventoryChecks++, answers.length - 1)];
    return JSON.stringify({ ok, problems: ok ? [] : ["no PR comment starting `<!-- factory:rework round=1 head=<sha> -->`"] });
  }
  if (name === "config") return JSON.stringify(scenario.config);
  if (name === "pr-size") return JSON.stringify(scenario.size);
  if (name.startsWith("body-check-")) return JSON.stringify({ ok: true, problems: [] });
  if (name.startsWith("paused-")) return false;
  if (name.startsWith("load-reviewer-")) return reviewer;
  if (name.startsWith("load-rework-") || name.startsWith("load-inventory-fix-")) return agentMd("rework");
  if (["to-draft", "make-draft", "unescalate"].includes(name) || name.startsWith("reviewed-head-")) return "ok";
  throw new Error(`unexpected step ${name}`);
};
const agentResult = (name: string, options: { model?: Model }): unknown => {
  trail.push(name);
  const round = /^review-(\d+)$/.exec(name);
  if (round) {
    models.push(options.model ?? {});
    if (Number(round[1]) >= scenario!.lastRound) throw new Ended();
    return { value: { verdict: "fail", findings: ["a finding"] } };
  }
  if (name.startsWith("rework-") || name.startsWith("inventory-fix-")) return { value: { outcome: "fixed", notes: "" } };
  throw new Error(`unexpected agent ${name}`);
};

const T3Fake = {
  workflow: (name: string, options: { version: number }, body: Body) => {
    loading.push({ name, version: options.version, body });
    return { name, version: options.version };
  },
  step: (name: string) => new Eff(() => stepResult(name)),
  agent: Object.assign((name: string, options: { model?: Model }) => new Eff(() => agentResult(name, options)), {
    try: (name: string, options: { model?: Model }) => new Eff(() => agentResult(name, options)),
  }),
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

// Workflow bodies read these globals both at load and while they run. Returns a function that restores them.
function installFakes(): () => void {
  const globals = globalThis as Record<string, unknown>;
  const names = ["T3", "Effect", "Schema", "Option", "Duration", "Schedule"];
  const saved = names.map((name) => [name, globals[name]] as const);
  globals.T3 = new Proxy(T3Fake, { get: (target, key) => (key in target ? target[key as keyof typeof T3Fake] : anything) });
  globals.Effect = EffectFake;
  for (const name of ["Schema", "Option", "Duration", "Schedule"]) globals[name] = anything;
  return () => {
    for (const [name, value] of saved) globals[name] = value;
  };
}

let loading: Registered[] = [];
async function loadBodies(file: string): Promise<Registered[]> {
  loading = [];
  const restore = installFakes();
  try {
    await import(`${file}?models=${Date.now()}-${Math.random()}`);
  } finally {
    restore();
  }
  return loading.filter((w) => w.name === "tt-review" || w.name === "tt-rereview");
}

/** The model of each review round, from round 1 up to `lastRound` (each earlier round fails and is reworked). */
function reviewModels(workflow: Registered, next: Scenario): Model[] {
  const restore = installFakes();
  scenario = next;
  models = [];
  trail = [];
  inventoryChecks = 0;
  try {
    drive(workflow.body({ url: "https://github.com/XScythe/trainingtracker/pull/1", title: "t" })[Symbol.iterator]());
  } catch (error) {
    if (!(error instanceof Ended)) throw error;
  } finally {
    scenario = undefined;
    restore();
  }
  return models;
}

const valid = (m: Model) => typeof m.instanceId === "string" && m.instanceId !== "" && typeof m.model === "string" && m.model !== "";
const label = (w: Registered) => `${w.name}@${w.version}`;

const current = readConfig();
// The config every run before this change journaled (and the one main had).
const journaledOld = { ...current, review: { lightMaxChangedLines: 30, lightModel: "github-copilot/gpt-6-luna" } };
const LIGHT_DOCS = { light: true, reason: "docs only" };
const LIGHT_SMALL = { light: true, reason: "12 changed lines outside protected paths" };
const FULL = { light: false };
const ownModel = { instanceId: reviewer.instance, model: reviewer.model };

// Versions deployed before review.laterRounds; they keep the light-review model from review.lightModel.
const LEGACY: Record<string, number[]> = { "tt-review": [2, 3, 4, 5, 6, 7], "tt-rereview": [1, 2, 3, 4, 5, 6] };
const LEGACY_LIGHT: Record<string, number[]> = { "tt-review": [4, 5, 6, 7], "tt-rereview": [3, 4, 5, 6] };

const registered = await loadBodies(WORKFLOW_FILE);
const newest = (name: string) => registered.filter((w) => w.name === name).sort((a, b) => b.version - a.version)[0];

describe("review round models", () => {
  test("every legacy review version is still registered", () => {
    for (const [name, versions] of Object.entries(LEGACY))
      for (const version of versions) expect(registered.some((w) => w.name === name && w.version === version)).toBe(true);
  });

  test("factory.json keeps a legacy review.lightModel for bodies loaded before the reload", () => {
    expect(typeof current.review.lightModel).toBe("string");
    expect(current.review.lightModel).not.toBe("");
  });

  for (const [configName, config] of [
    ["current config", current],
    ["journaled old config", journaledOld],
  ] as const) {
    for (const [sizeName, size, lastRound] of [
      ["light (docs only)", LIGHT_DOCS, 1],
      ["light (small)", LIGHT_SMALL, 1],
      ["full", FULL, 3],
    ] as const) {
      test(`every version gives every ${sizeName} round a model, with the ${configName}`, () => {
        for (const w of registered) {
          const got = reviewModels(w, { config, size, lastRound });
          expect({ w: label(w), rounds: got.length }).toEqual({ w: label(w), rounds: lastRound });
          for (const m of got) expect({ w: label(w), valid: valid(m), m }).toEqual({ w: label(w), valid: true, m });
        }
      });
    }
  }

  test("legacy versions keep their routing: light round 1 on review.lightModel, full rounds on the reviewer's model", () => {
    for (const config of [current, journaledOld]) {
      for (const w of registered.filter((r) => LEGACY[r.name].includes(r.version))) {
        const light = LEGACY_LIGHT[w.name].includes(w.version);
        for (const size of [LIGHT_DOCS, LIGHT_SMALL]) {
          expect({ w: label(w), m: reviewModels(w, { config, size, lastRound: 1 }) }).toEqual({
            w: label(w),
            m: [light ? { instanceId: reviewer.instance, model: config.review.lightModel } : ownModel],
          });
        }
        expect({ w: label(w), m: reviewModels(w, { config, size: FULL, lastRound: 3 }) }).toEqual({
          w: label(w),
          m: [ownModel, ownModel, ownModel],
        });
      }
    }
  });

  for (const name of ["tt-review", "tt-rereview"]) {
    test(`${name} newest version: round 1 (light or full) on the reviewer's model, later rounds on review.laterRounds`, () => {
      const w = newest(name);
      expect(LEGACY[name]).not.toContain(w.version);
      const later = { instanceId: current.review.laterRounds?.instance, model: current.review.laterRounds?.model };
      expect(valid(later)).toBe(true);
      expect(later).not.toEqual(ownModel);
      for (const size of [LIGHT_DOCS, LIGHT_SMALL]) expect(reviewModels(w, { config: current, size, lastRound: 1 })).toEqual([ownModel]);
      expect(reviewModels(w, { config: current, size: FULL, lastRound: 3 })).toEqual([ownModel, later, later]);
    });

    test(`${name} newest version replaying a journaled old config: every round on the reviewer's model`, () => {
      const w = newest(name);
      for (const size of [LIGHT_DOCS, LIGHT_SMALL])
        expect(reviewModels(w, { config: journaledOld, size, lastRound: 1 })).toEqual([ownModel]);
      expect(reviewModels(w, { config: journaledOld, size: FULL, lastRound: 3 })).toEqual([ownModel, ownModel, ownModel]);
    });
  }

  test("only the newest versions check the rework's class inventory", () => {
    for (const w of registered) {
      reviewModels(w, { config: current, size: FULL, lastRound: 2 });
      const checks = trail.filter((n) => n.startsWith("inventory-check-"));
      expect({ w: label(w), checks }).toEqual({ w: label(w), checks: w === newest(w.name) ? ["inventory-check-1-1"] : [] });
    }
  });

  for (const name of ["tt-review", "tt-rereview"]) {
    test(`${name} newest version sends an incomplete inventory back to rework once, then reviews again`, () => {
      reviewModels(newest(name), { config: current, size: FULL, lastRound: 2, inventory: [false, true] });
      expect(trail.slice(trail.indexOf("rework-1"))).toEqual([
        "rework-1",
        "inventory-check-1-1",
        "load-inventory-fix-1-1",
        "inventory-fix-1-1",
        "inventory-check-1-2",
        "body-check-2-1",
        "reviewed-head-2",
        "load-reviewer-2",
        "review-2",
      ]);
    });

    test(`${name} newest version reviews again when the inventory stays incomplete`, () => {
      reviewModels(newest(name), { config: current, size: FULL, lastRound: 2, inventory: [false] });
      expect(trail.filter((n) => n.startsWith("inventory-"))).toEqual(["inventory-check-1-1", "inventory-fix-1-1", "inventory-check-1-2"]);
      expect(trail.at(-1)).toBe("review-2");
    });
  }

  test("a config without review.lightModel would leave a legacy light round without a model", () => {
    const { lightModel: _dropped, ...review } = current.review;
    const w = registered.find((r) => r.name === "tt-review" && r.version === 7)!;
    expect(reviewModels(w, { config: { ...current, review }, size: LIGHT_DOCS, lastRound: 1 }).every(valid)).toBe(false);
  });
});

// The body T3 runs right now is main's: it keeps running after the nightly pull until deploy.ts reloads T3.
const mainBody = (() => {
  try {
    return execFileSync("git", ["show", "origin/main:factory/workflows/trainingtracker-factory.ts"], {
      cwd: factoryDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
})();
describe.skipIf(mainBody === null)("the body deployed from origin/main, reading this branch's factory.json", () => {
  test("gives every light and full review round a model", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "tt-review-models-")), "trainingtracker-factory.ts");
    writeFileSync(file, mainBody!);
    const deployed = await loadBodies(file);
    expect(deployed.length).toBeGreaterThan(0);
    for (const w of deployed) {
      for (const [size, lastRound] of [
        [LIGHT_DOCS, 1],
        [LIGHT_SMALL, 1],
        [FULL, 3],
      ] as const) {
        const got = reviewModels(w, { config: current, size, lastRound });
        for (const m of got) expect({ w: label(w), valid: valid(m), m }).toEqual({ w: label(w), valid: true, m });
      }
    }
  });
});
