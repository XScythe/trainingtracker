// Runs the factory's T3 workflows on a scripted stand-in for T3, for tests of what a workflow does through its public
// interface: the commands it runs (git, gh, the factory's scripts), the brief it hands an agent, how it ends, and the
// runs it starts. Only a journal a test supplies names steps. The workflow file runs as written; only T3's globals and
// `node:child_process` are replaced, so a command the workflow starts reaches `respond` and is recorded.
import { mock } from "bun:test";
import * as childProcess from "node:child_process";
import { join } from "node:path";
import { factoryDir } from "./lib";

const WORKFLOW_FILE = join(factoryDir, "workflows", "trainingtracker-factory.ts");

/** A command a workflow ran. Factory scripts show as `bun <path>/<name>.ts <args>`; `script` reads them out. */
export type Call = { command: string; args: string[] };
/** The factory script a call ran (`usage-limit.ts`), with its arguments; null for any other command. */
export const script = (call: Call): { name: string; args: string[] } | null => {
  const path = call.args[0] ?? "";
  return call.command === "bun" && path.includes("/factory/scripts/") ? { name: path.split("/").at(-1)!, args: call.args.slice(1) } : null;
};
/** Calls of one factory script. */
export const scriptCalls = (calls: readonly Call[], name: string) =>
  calls.map(script).filter((s) => s?.name === name) as { name: string; args: string[] }[];
/** `command arg arg` for each call, for comparing whole sequences. */
export const lines = (calls: readonly Call[]) => calls.map((c) => [script(c)?.name ?? c.command, ...(script(c)?.args ?? c.args)].join(" "));

// Captured before the replacement below, which `import *` would otherwise see through its live bindings.
const real = { ...childProcess };
type Handler = (call: Call) => string | Error | undefined;
let handler: Handler | null = null;
// One process-wide replacement that hands every call to the running scenario and otherwise runs the real thing, so
// other test files that use `node:child_process` are unaffected.
void mock.module("node:child_process", () => ({
  ...real,
  execFile: (command: string, args: string[], options: unknown, done: (error: Error | null, stdout: string, stderr: string) => void) => {
    if (!handler) return (real.execFile as (...a: unknown[]) => unknown)(command, args, options, done);
    const answer = handler({ command, args });
    if (answer instanceof Error) done(answer, "", answer.message);
    else done(null, `${answer ?? ""}\n`, "");
    return undefined;
  },
}));

/**
 * For a test with its own fake T3: while `during` runs, every `execFile` is answered by `respond` and nothing starts.
 * That test imports this module, so the replacement above is in place before the workflow file loads.
 */
export const answeringCommands = async <T>(respond: Handler, during: () => T | Promise<T>): Promise<T> => {
  const before = handler;
  handler = respond;
  try {
    return await during();
  } finally {
    handler = before;
  }
};

// A minimal stand-in for Effect: `yield*` hands the effect to the driver, which runs it.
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
  while (!next.done) {
    try {
      next = gen.next(await (next.value as Eff).run());
    } catch (error) {
      next = gen.throw(error);
    }
  }
  return next.value;
};
const anything: unknown = new Proxy(function () {}, {
  get: (_target, key) => (key === Symbol.toPrimitive ? () => "stub" : anything),
  apply: () => anything,
});

class Ended extends Error {
  constructor(
    readonly kind: "stopped" | "skipped",
    readonly reason: string,
  ) {
    super(`${kind}: ${reason}`);
  }
}

type Body = (payload: unknown) => Eff;
type Registered = { name: string; version: number; body: Body; triggered: boolean };
const registry: Registered[] = [];

/** What a scenario sets up: how commands, the agent, the store and the run list answer. */
export type World = {
  /** Output of a command (an Error fails it); undefined is empty output. */
  respond?: Handler;
  /** What `agent.try` hands back, per attempt. */
  attempt?: unknown;
  /** The workflow store, by key. */
  store?: Record<string, unknown>;
  /** Statuses of the `tt-implement` runs T3 lists. */
  implementRuns?: string[];
  /** Results an interrupted run had journaled, by step. */
  journal?: Record<string, unknown>;
};
/** What happened: how the run ended and everything it did on the outside. */
export type Outcome = {
  result?: unknown;
  stopped?: string;
  skipped?: string;
  /** The error the run failed with, when it neither returned, stopped nor skipped. */
  failed?: string;
  calls: Call[];
  /** The brief of every agent started. */
  briefs: string[];
  /** The payloads of the runs it started. */
  started: unknown[];
  /** Every run it started: which workflow, under which key, with what payload. */
  starts: { workflow?: string; key?: string; payload: unknown }[];
  /** What it wrote to the store, by key. */
  stored: Record<string, unknown>;
  /** The waits it opened, with their timeouts. */
  waits: { name: string; timeout?: string }[];
};

// The scenario now running. The workflow file takes T3's functions once, when it loads, so they read this each call.
let current: { world: World; outcome: Outcome } = {
  world: {},
  outcome: { calls: [], briefs: [], started: [], starts: [], stored: {}, waits: [] },
};
const t3 = {
  workflow: (name: string, options: { version: number; triggers?: unknown[] }, body: Body) => {
    registry.push({ name, version: options.version, body, triggered: (options.triggers?.length ?? 0) > 0 });
    return { name, version: options.version };
  },
  title: () => new Eff(() => undefined),
  subject: () => new Eff(() => undefined),
  tags: () => new Eff(() => undefined),
  // As T3 replays a journal: a step found in it hands back what it recorded and does not run again.
  step: (name: string, _options: unknown, effect: Eff) => {
    const journal = current.world.journal ?? {};
    return name in journal ? new Eff(() => journal[name]) : effect;
  },
  agent: Object.assign(() => anything, {
    try: (_name: string, options: { brief: string }) =>
      new Eff(() => {
        current.outcome.briefs.push(options.brief);
        return current.world.attempt;
      }),
  }),
  store: {
    entry: (key: string) => ({
      get: new Eff(() => ({ isSome: key in (current.world.store ?? {}), value: current.world.store?.[key] })),
      set: (value: unknown) =>
        new Eff(() => {
          current.world.store = { ...current.world.store, [key]: value };
          current.outcome.stored[key] = value;
        }),
    }),
  },
  // A wait whose timeout runs out: what a channel nobody signals does.
  wait: (name: string, options: { timeout?: string }) =>
    new Eff(() => {
      current.outcome.waits.push({ name, timeout: options.timeout });
      return { isSome: false };
    }),
  runs: () => new Eff(() => (current.world.implementRuns ?? []).map((status) => ({ status }))),
  start: (workflow: { name?: string }, payload: unknown, options?: { key?: string }) =>
    new Eff(() => {
      current.outcome.started.push(payload);
      current.outcome.starts.push({ workflow: workflow?.name, key: options?.key, payload });
      return { runId: `run-${current.outcome.started.length}` };
    }),
  skip: (reason: string) =>
    new Eff(() => {
      throw new Ended("skipped", reason);
    }),
  stop: (reason: string) =>
    new Eff(() => {
      throw new Ended("stopped", reason);
    }),
};

const install = (world: World, outcome: Outcome): (() => void) => {
  const globals = globalThis as Record<string, unknown>;
  const names = ["T3", "Effect", "Schema", "Option", "Duration", "Schedule"];
  const saved = names.map((name) => [name, globals[name]] as const);
  const before = current;
  current = { world, outcome };
  globals.T3 = new Proxy(t3, { get: (target, key) => (key in target ? target[key as keyof typeof t3] : anything) });
  globals.Effect = {
    gen: (f: () => Generator<unknown, unknown, unknown>) => new Eff(() => drive(f())),
    fn:
      (f: (...args: unknown[]) => Generator<unknown, unknown, unknown>) =>
      (...args: unknown[]) =>
        new Eff(() => drive(f(...args))),
    map: (f: (value: unknown) => unknown) => (e: Eff) => new Eff(async () => f(await e.run())),
    try: ({ try: attempt, catch: toError }: { try: () => unknown; catch: (error: unknown) => unknown }) =>
      new Eff(() => {
        try {
          return attempt();
        } catch (error) {
          throw toError(error);
        }
      }),
    tryPromise: ({ try: attempt, catch: toError }: { try: () => Promise<unknown>; catch: (error: unknown) => unknown }) =>
      new Eff(async () => {
        try {
          return await attempt();
        } catch (error) {
          throw toError(error);
        }
      }),
    succeed: (value: unknown) => new Eff(() => value),
    fail: (error: unknown) =>
      new Eff(() => {
        throw error;
      }),
  };
  globals.Option = {
    getOrElse: (option: { isSome: boolean; value?: unknown }, orElse: () => unknown) => (option.isSome ? option.value : orElse()),
    isNone: (option: { isSome: boolean }) => !option.isSome,
  };
  for (const name of ["Schema", "Duration", "Schedule"]) globals[name] = anything;
  return () => {
    current = before;
    for (const [name, value] of saved) globals[name] = value;
  };
};

let loaded: Promise<void> | null = null;
/** Loads the workflow file once, registering every version of every workflow. */
const load = (): Promise<void> => {
  loaded ??= (async () => {
    const outcome: Outcome = { calls: [], briefs: [], started: [], starts: [], stored: {}, waits: [] };
    const restore = install({}, outcome);
    const saved = { project: process.env.TT_PROJECT, bun: process.env.BUN_BIN };
    process.env.TT_PROJECT = join(factoryDir, "..");
    process.env.BUN_BIN = "bun";
    try {
      await import(`${WORKFLOW_FILE}?harness=${Date.now()}`);
    } finally {
      restore();
      for (const [name, value] of [
        ["TT_PROJECT", saved.project],
        ["BUN_BIN", saved.bun],
      ] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  })();
  return loaded;
};

/** The versions registered under `name`, newest first. */
/** The versions of `name` that declare triggers, oldest first. */
export const triggeredVersions = async (name: string): Promise<number[]> => {
  await load();
  return registry
    .filter((r) => r.name === name && r.triggered)
    .map((r) => r.version)
    .sort((a, b) => a - b);
};

export const versionsOf = async (name: string): Promise<number[]> => {
  await load();
  return registry
    .filter((w) => w.name === name)
    .map((w) => w.version)
    .sort((a, b) => b - a);
};

/** Runs one version of a workflow with `payload` in `world`, and reports what it did. */
export async function runWorkflow(name: string, version: number, payload: unknown, world: World = {}): Promise<Outcome> {
  await load();
  const found = registry.find((w) => w.name === name && w.version === version);
  if (!found) throw new Error(`${name}@${version} is not registered`);
  const outcome: Outcome = { calls: [], briefs: [], started: [], starts: [], stored: {}, waits: [] };
  const restore = install(world, outcome);
  handler = (call) => {
    outcome.calls.push(call);
    return world.respond?.(call);
  };
  try {
    outcome.result = await drive(found.body(payload)[Symbol.iterator]());
  } catch (error) {
    if (error instanceof Ended) outcome[error.kind] = error.reason;
    else outcome.failed = error instanceof Error ? error.message : String(error);
  } finally {
    handler = null;
    restore();
  }
  return outcome;
}
