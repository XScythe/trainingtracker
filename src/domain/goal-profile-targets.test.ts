import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GOAL_PROFILE_TARGETS } from "./goal-profile-targets";

/** The keys of the Sources list of the research document, e.g. "ACSM 2009" from "- ACSM 2009: American College…". */
const [, sourcesList = ""] = readFileSync("docs/research/goal-profile-targets.md", "utf8").split("\n## Sources\n");
const known = [...sourcesList.matchAll(/^- ([^:]+):/gm)].map((m) => m[1]);

describe("Goal Profile targets", () => {
  const targets = Object.entries(GOAL_PROFILE_TARGETS).flatMap(([goal, { reps, restMinutes }]) => [
    { target: `${goal} reps`, sources: reps.sources },
    { target: `${goal} rest`, sources: restMinutes.sources },
  ]);

  it.each(targets)("$target cites sources on the research document's list", ({ sources }) => {
    expect(sources).not.toHaveLength(0);
    expect(sources.filter((s) => !known.includes(s))).toEqual([]);
  });
});
