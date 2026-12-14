// Splits the Maestro flows across emulator jobs so they finish at about the same time.
// Usage:
//   bun scripts/ci/maestro-shards.ts plan [<timings.json>...]   prints `matrix=<json>` for GITHUB_OUTPUT, a table on stderr
//   bun scripts/ci/maestro-shards.ts timings <maestro.log>      prints the passed flows' durations as JSON
// A flow costs what it took last time (the timings of earlier runs); a flow no run has timed yet costs its command count,
// subflows included, at the seconds per command the timed flows average. Shards are added while each one ends the run
// sooner, so added flows add shards rather than lengthen each one.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * A run ends with its longest shard, and no plan ends before its longest flow. Another emulator job is worth starting only
 * if the plan with the most shards would end more than this much sooner without it.
 */
const SLACK_SECONDS = 15;
/**
 * The most emulator jobs one run starts. The free plan runs 20 jobs at once across all workflows, and a few PRs can be
 * ready together; with all of these busy, a longer shard is still faster than waiting for a runner.
 */
export const MAX_SHARDS = 6;
/** Seconds per command before any flow has been timed. */
const DEFAULT_SECONDS_PER_COMMAND = 1.5;

export type Timings = Record<string, number>;
export type Shard = { flows: string[]; seconds: number };

/** "[Passed] session (1m 48s)" lines of a `maestro test` log, as seconds by flow name. Failed flows stopped early. */
export function parseTimings(log: string): Timings {
  const timings: Timings = {};
  for (const [, name, minutes, seconds] of log.matchAll(/^\[Passed\] (.+?) \((?:(\d+)m ?)?(?:(\d+)s)?\)/gm)) {
    if (name === undefined || (minutes === undefined && seconds === undefined)) continue;
    timings[name] = Number(minutes ?? 0) * 60 + Number(seconds ?? 0);
  }
  return timings;
}

/** Bun's YAML parser; the app's tsconfig does not load Bun's types, and the script only runs under Bun. */
const parseYaml = (text: string): unknown =>
  (globalThis as unknown as { Bun: { YAML: { parse(text: string): unknown } } }).Bun.YAML.parse(text);

/** A flow file's commands: the document after its header, or the whole file when it is only a list. */
function commandsOf(file: string, read: (file: string) => string): unknown[] {
  const parsed = parseYaml(read(file));
  if (!Array.isArray(parsed)) return [];
  const last: unknown = parsed.at(-1);
  // A header and a list parse as two documents; a bare list parses as the list itself.
  return Array.isArray(last) ? last : parsed;
}

/** Commands in a flow file, counting each `runFlow` as the commands it runs; subflow paths are relative to the file naming them. */
export function flowCommandCount(file: string, read: (file: string) => string = (f) => readFileSync(f, "utf8")): number {
  const count = (commands: unknown, from: string): number => {
    if (!Array.isArray(commands)) return 0;
    let total = 0;
    for (const command of commands) {
      total += 1;
      if (typeof command !== "object" || command === null) continue;
      for (const [name, value] of Object.entries(command)) {
        const nested = typeof value === "object" && value !== null ? (value as { file?: unknown; commands?: unknown }) : null;
        const subflow = name === "runFlow" ? (typeof value === "string" ? value : nested?.file) : undefined;
        if (typeof subflow === "string") {
          const resolved = path.join(path.dirname(from), subflow);
          total += count(commandsOf(resolved, read), resolved);
        } else if (nested && "commands" in nested) total += count(nested.commands, from);
      }
    }
    return total;
  };
  return count(commandsOf(file, read), file);
}

/** Each flow's expected seconds: its last timing, or its command count at the timed flows' rate. */
export function flowCosts(commandCounts: Record<string, number>, timings: Timings): Record<string, number> {
  const timed = Object.keys(commandCounts).filter((name) => timings[name] !== undefined);
  const timedCommands = timed.reduce((sum, name) => sum + (commandCounts[name] ?? 0), 0);
  const timedSeconds = timed.reduce((sum, name) => sum + (timings[name] ?? 0), 0);
  const rate = timedCommands > 0 ? timedSeconds / timedCommands : DEFAULT_SECONDS_PER_COMMAND;
  return Object.fromEntries(
    Object.entries(commandCounts).map(([name, commands]) => [name, timings[name] ?? Math.max(1, Math.round(commands * rate))]),
  );
}

/** Longest flow first, each to the shard with the least so far (ties to the lower shard). */
function fill(flows: [string, number][], count: number): Shard[] {
  const shards: Shard[] = Array.from({ length: count }, () => ({ flows: [], seconds: 0 }));
  for (const [name, seconds] of flows) {
    const lightest = shards.reduce((best, shard) => (shard.seconds < best.seconds ? shard : best));
    lightest.flows.push(name);
    lightest.seconds += seconds;
  }
  return shards;
}

const longest = (shards: Shard[]) => Math.max(...shards.map((shard) => shard.seconds));

/**
 * Flows into shards of about equal seconds: the fewest shards that end within `SLACK_SECONDS` of the most there can be
 * (`MAX_SHARDS`, or one per flow). The plan is the same for the same costs.
 */
export function planShards(costs: Record<string, number>): Shard[] {
  const flows = Object.entries(costs).sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  const most = Math.max(1, Math.min(MAX_SHARDS, flows.length));
  const soonest = longest(fill(flows, most)) + SLACK_SECONDS;
  let count = 1;
  while (count < most && longest(fill(flows, count)) > soonest) count += 1;
  return fill(flows, count).filter((shard) => shard.flows.length > 0);
}

/**
 * The flow files at the top of `dir`, by file name: `.yaml` and `.yml`, as Maestro reads them, without its `config` file.
 * Subflows live in subfolders.
 */
export function flowFiles(dir: string): string[] {
  return readdirSync(dir).filter((f) => /(?<!^config)\.ya?ml$/.test(f) && statSync(path.join(dir, f)).isFile());
}

/** The name Maestro logs for a flow without a `name:` header, which its timing is kept under. */
const flowName = (file: string) => file.replace(/\.ya?ml$/, "");

function main(argv: string[]) {
  const [mode, ...args] = argv;
  if (mode === "timings") {
    const [log] = args;
    if (!log) throw new Error("timings needs a maestro.log");
    console.log(JSON.stringify(parseTimings(readFileSync(log, "utf8"))));
    return;
  }
  if (mode !== "plan") throw new Error(`usage: maestro-shards.ts plan [<timings.json>...] | timings <maestro.log>`);
  // Later files win: pass them oldest first.
  const timings: Timings = Object.assign({}, ...args.map((file) => JSON.parse(readFileSync(file, "utf8")) as Timings));
  const dir = ".maestro";
  // Keyed by file name, so that `a.yaml` and `a.yml` are two flows.
  const files = flowFiles(dir);
  const commandCounts = Object.fromEntries(files.map((f) => [f, flowCommandCount(path.join(dir, f))]));
  const fileTimings: Timings = Object.fromEntries(
    files.flatMap((f) => {
      const seconds = timings[flowName(f)];
      return seconds === undefined ? [] : [[f, seconds]];
    }),
  );
  const costs = flowCosts(commandCounts, fileTimings);
  const shards = planShards(costs);
  const include = shards.map((shard, i) => ({
    shard: i + 1,
    // One path per line, so a file name with a space stays one path (scripts/ci/maestro-run.sh).
    flows: shard.flows.map((file) => `${dir}/${file}`).join("\n"),
  }));
  console.log(`matrix=${JSON.stringify({ include })}`);
  for (const [i, shard] of shards.entries()) {
    const list = shard.flows.map((file) => `${file} ${costs[file]}s${fileTimings[file] === undefined ? " (estimated)" : ""}`);
    console.error(`shard ${i + 1}: ~${shard.seconds}s: ${list.join(", ")}`);
  }
}

if (import.meta.main) main(process.argv.slice(2));
