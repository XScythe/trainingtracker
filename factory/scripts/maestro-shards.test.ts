import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import path from "node:path";
import { flowCommandCount, flowCosts, MAX_SHARDS, parseTimings, planShards, TARGET_SECONDS } from "../../scripts/ci/maestro-shards";

describe("parseTimings", () => {
  test("reads the passed flows of a maestro test log, in seconds", () => {
    const log = [
      "Waiting for flows to complete...",
      "[Passed] exercise-library (1m 16s)",
      "ERROR        | Failed to bind to texture: invalid color buffer.",
      "[Passed] home (16s)",
      "[Passed] session-report (2m)",
      "[Failed] analytics (1m 2s) (Element not found)",
      "9/9 Flows Passed in 10m 35s",
    ].join("\n");
    expect(parseTimings(log)).toEqual({ "exercise-library": 76, home: 16, "session-report": 120 });
  });
});

describe("flowCommandCount", () => {
  const files: Record<string, string> = {
    ".maestro/flow.yaml": [
      "appId: app.example",
      "---",
      "- runFlow: subflows/start.yaml",
      "- tapOn: Home",
      "- runFlow:",
      "    when:",
      "      visible: Later",
      "    commands:",
      "      - tapOn: Later",
      "      - back",
      "- repeat:",
      "    times: 2",
      "    commands:",
      "      - scroll",
    ].join("\n"),
    ".maestro/subflows/start.yaml": ["appId: app.example", "---", "- launchApp", "- runFlow: inner.yaml"].join("\n"),
    ".maestro/subflows/inner.yaml": ["- tapOn: Start", "- tapOn: Go"].join("\n"),
  };
  const read = (file: string) => {
    const content = files[file];
    if (content === undefined) throw new Error(`no ${file}`);
    return content;
  };

  test("counts each command, a runFlow as what it runs, and subflows relative to the file naming them", () => {
    // runFlow(1) + start: launchApp(1) + runFlow(1) + inner(2); tapOn(1); runFlow(1) + 2 inline; repeat(1) + 1.
    expect(flowCommandCount(".maestro/flow.yaml", read)).toBe(5 + 1 + 3 + 2);
  });

  test("counts every flow in .maestro", () => {
    const dir = path.join(import.meta.dir, "..", "..", ".maestro");
    const flows = readdirSync(dir).filter((f) => f.endsWith(".yaml"));
    expect(flows.length).toBeGreaterThan(0);
    for (const flow of flows) expect(flowCommandCount(path.join(dir, flow))).toBeGreaterThan(0);
  });
});

describe("flowCosts", () => {
  test("uses a flow's timing, and estimates an untimed one at the timed flows' seconds per command", () => {
    expect(flowCosts({ timed: 50, other: 10, fresh: 40 }, { timed: 100, other: 20, gone: 999 })).toEqual({
      timed: 100,
      other: 20,
      fresh: 80,
    });
  });

  test("estimates every flow when none is timed yet", () => {
    expect(flowCosts({ a: 10, b: 20 }, {})).toEqual({ a: 15, b: 30 });
  });
});

describe("planShards", () => {
  const flows = (count: number, seconds: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`f${i}`, seconds]));

  test("runs every flow exactly once", () => {
    const costs = { a: 128, b: 114, c: 108, d: 84, e: 76, f: 47, g: 38, h: 25, i: 16 };
    const shards = planShards(costs);
    expect(shards.flatMap((s) => s.flows).sort()).toEqual(Object.keys(costs).sort());
    expect(shards.map((s) => s.seconds).reduce((a, b) => a + b)).toBe(636);
  });

  test("adds shards as flows are added, about one per target's worth of seconds", () => {
    expect(planShards(flows(2, 60))).toHaveLength(1);
    expect(planShards(flows(9, 70))).toHaveLength(Math.ceil((9 * 70) / TARGET_SECONDS));
    expect(planShards(flows(100, 120))).toHaveLength(MAX_SHARDS);
  });

  test("never plans more shards than flows", () => {
    expect(planShards({ long: 3000 })).toEqual([{ flows: ["long"], seconds: 3000 }]);
  });

  test("balances the shards: none ends later than the longest flow past an even split", () => {
    const costs = { a: 128, b: 114, c: 108, d: 84, e: 76, f: 47, g: 38, h: 25, i: 16, j: 130 };
    const shards = planShards(costs);
    const even = 766 / shards.length;
    for (const shard of shards) expect(shard.seconds).toBeLessThanOrEqual(even + 130);
    // Longest-first greedy on these costs: within a flow of each other.
    const seconds = shards.map((s) => s.seconds);
    expect(Math.max(...seconds) - Math.min(...seconds)).toBeLessThanOrEqual(130);
  });

  test("plans the same shards for the same costs, whatever order they come in", () => {
    const costs = { b: 40, a: 40, c: 90, d: 300 };
    const reversed = Object.fromEntries(Object.entries(costs).toReversed());
    expect(planShards(reversed)).toEqual(planShards(costs));
  });
});
