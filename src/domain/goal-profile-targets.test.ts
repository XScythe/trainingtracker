// test-inputs: docs/research/goal-profile-targets.md
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  activeTargets,
  GOAL_PROFILE_TARGETS,
  isTrainingExperience,
  TRAINING_EXPERIENCES,
  trendWeightRate,
  type ActiveTargets,
} from "./goal-profile-targets";
import { GOAL_PROFILES, type GoalProfile } from "./program";
import { trendWeight, weeklyTrendChangeKg } from "./trend-weight";
import { displayToKg } from "./units";

/** The approved document is the source of truth: its tables are read here, not copied. */
const approved = readFileSync(path.join(__dirname, "..", "..", "docs", "research", "goal-profile-targets.md"), "utf8");

const cellsOf = (line: string) =>
  line
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());

const sectionOf = (heading: string) => approved.split(`\n## ${heading}\n`)[1].split("\n## ")[0];

/** The document's name for each target's row. */
const ROWS = {
  reps: "Reps",
  hardSetsPerMusclePerWeek: "Hard Sets / muscle / week",
  restMinutes: "Rest (min)",
  rir: "RIR",
  cardioMinutesPerWeek: "Cardio / week (min)",
  trendWeightChangePercentPerWeek: "Trend Weight change / wk",
} as const;

type Metric = keyof typeof ROWS;

/** The numbers of a cell such as "6-10", "0 to +0.25%" or "between -0.25% and +0.25% (exclusive)". */
const numbersOf = (cell: string) => [...cell.replace(/(\d)-(?=\d)/g, "$1 ").matchAll(/[+-]?\d+(\.\d+)?/g)].map((m) => Number(m[0]));

function approvedTarget(goal: GoalProfile, metric: Metric, column: number) {
  const row = sectionOf(goal)
    .split("\n")
    .map(cellsOf)
    .find((cells) => cells[0] === ROWS[metric]);
  if (!row) throw new Error(`no ${ROWS[metric]} row for ${goal}`);
  const values = row.slice(1, 4);
  // "same" repeats the column to its left.
  let at = column;
  while (values[at] === "same") at -= 1;
  const [min, max] = numbersOf(values[at]);
  const [, sources, note] = /^(.*?)(?:\s*\[(.*)\])?$/.exec(row[4])!;
  return { min, max, sources: sources.split(";").map((s) => s.trim()), note: note ?? null, exclusive: values[at].includes("exclusive") };
}

const METRICS = Object.keys(ROWS) as Metric[];

const everyCell = GOAL_PROFILES.flatMap((goal) =>
  TRAINING_EXPERIENCES.flatMap((experience, column) => METRICS.map((metric) => [goal, experience, metric, column] as const)),
);

describe("activeTargets", () => {
  it("covers every cell of the approved tables", () => {
    expect(everyCell).toHaveLength(5 * 3 * 6);
  });

  it.each(everyCell)("%s, %s: %s matches the approved data", (goal, experience, metric, column) => {
    const expected = approvedTarget(goal, metric, column);
    const target = activeTargets(goal, experience)[metric];
    expect([target.min, target.max]).toEqual([expected.min, expected.max]);
    expect(target.citations.map((c) => c.source)).toEqual(expected.sources);
    // "A editorial" says that only the advanced band is.
    const onlyAdvanced = expected.note === "A editorial";
    expect(target.note).toBe(onlyAdvanced ? (experience === "advanced" ? "editorial" : null) : expected.note);
  });

  it("gives every source its full citation from the approved document's Sources list", () => {
    const listed = sectionOf("Sources")
      .split("\n")
      .filter((line) => line.startsWith("- "))
      // The document writes titles in _italics_.
      .map((line) => line.slice(2).replaceAll("_", ""));
    const citations = everyCell.flatMap(([goal, experience, metric]) => {
      const target: ActiveTargets[Metric] = activeTargets(goal, experience)[metric];
      return target.citations;
    });
    expect(citations.length).toBeGreaterThanOrEqual(everyCell.length);
    for (const { source, reference } of citations) expect(listed).toContain(`${source}: ${reference}`);
  });

  it("marks the maintenance bands, whose ends are already outside them, as exclusive", () => {
    for (const [goal, experience, , column] of everyCell.filter(([, , metric]) => metric === "trendWeightChangePercentPerWeek")) {
      expect(activeTargets(goal, experience).trendWeightChangePercentPerWeek.exclusive).toBe(
        approvedTarget(goal, "trendWeightChangePercentPerWeek", column).exclusive,
      );
    }
    expect(activeTargets("General Fitness", "advanced").trendWeightChangePercentPerWeek).toMatchObject({
      min: -0.25,
      max: 0.25,
      exclusive: true,
    });
  });

  // "Where a goal's cardio target is below 150 [...] the app should still show the 150-minute health guideline separately."
  it("adds the 150-minute health guideline where a Goal Profile's cardio target is below it", () => {
    for (const experience of TRAINING_EXPERIENCES) {
      for (const goal of ["Strength", "Hypertrophy"] as const) {
        const { healthMinimum } = activeTargets(goal, experience).cardioMinutesPerWeek;
        expect(healthMinimum?.minutes).toBe(150);
        expect(healthMinimum?.citations.map((c) => c.source)).toEqual(["WHO 2020", "Garber 2011"]);
      }
      for (const goal of ["Muscular Endurance", "Fat Loss", "General Fitness"] as const) {
        expect(activeTargets(goal, experience).cardioMinutesPerWeek.healthMinimum).toBeNull();
      }
    }
  });

  it("says which Goal Profile and Training Experience the targets are for", () => {
    expect(activeTargets("Fat Loss", "beginner")).toMatchObject({ goalProfile: "Fat Loss", trainingExperience: "beginner" });
  });
});

describe("isTrainingExperience", () => {
  it("accepts the three levels only", () => {
    expect(TRAINING_EXPERIENCES).toEqual(["beginner", "intermediate", "advanced"]);
    expect(isTrainingExperience("advanced")).toBe(true);
    expect(isTrainingExperience("Advanced")).toBe(false);
    expect(isTrainingExperience(null)).toBe(false);
  });
});

describe("trendWeightRate", () => {
  const fatLoss = activeTargets("Fat Loss", "intermediate").trendWeightChangePercentPerWeek;
  const maintenance = activeTargets("General Fitness", "intermediate").trendWeightChangePercentPerWeek;

  it.each([
    [-0.48, -0.6, "within"],
    [-0.6, -0.75, "within"],
    [-0.4, -0.5, "within"],
    [-0.72, -0.9, "below"],
    [-0.08, -0.1, "above"],
    [0.4, 0.5, "above"],
  ] as const)("places a change of %s kg a week at 80 kg in the Fat Loss range as %s%%, %s", (changeKg, percent, standing) => {
    expect(trendWeightRate(changeKg, 80, fatLoss)).toEqual({ percent, standing });
  });

  it.each([
    [0.19, 0.24, "within"],
    [0.2, 0.25, "above"],
    [-0.2, -0.25, "below"],
    [0, 0, "within"],
  ] as const)("leaves the ends of a maintenance band outside it: %s kg is %s%%, %s", (changeKg, percent, standing) => {
    expect(trendWeightRate(changeKg, 80, maintenance)).toEqual({ percent, standing });
  });

  // The verdict is on the rate itself, never on the figure rounded to be read.
  it.each([
    [-0.60032, 80, "Fat Loss", -0.7504, "below"],
    [-0.39968, 80, "Fat Loss", -0.4996, "above"],
    [0.2, 80.2, "General Fitness", 0.249, "within"],
    [-0.2, 79.8, "General Fitness", -0.251, "below"],
    [0.2, 80, "General Fitness", 0.25, "above"],
    [-0.0008, 80, "Strength", -0.001, "below"],
    [0.0008, 80, "Strength", 0.001, "within"],
    [0.400008, 80, "Strength", 0.50001, "above"],
  ] as const)(
    "judges %s kg a week at %s kg for %s on the rate itself, and reads it as %s percent, %s",
    (changeKg, trendKg, goal, percent, standing) => {
      const range = activeTargets(goal, "beginner").trendWeightChangePercentPerWeek;
      expect(trendWeightRate(changeKg, trendKg, range)).toEqual({ percent, standing });
    },
  );
});

/** Every end of every approved band of weekly change, with the ends of its band and whether they are outside it. */
const bandEnds = GOAL_PROFILES.flatMap((goal) =>
  TRAINING_EXPERIENCES.flatMap((experience, column) => {
    const band = approvedTarget(goal, "trendWeightChangePercentPerWeek", column);
    return ([band.min, band.max] as const).map((end) => [goal, experience, end, band] as const);
  }),
);

describe("the boundaries of every approved band of weekly change", () => {
  it("are both ends of all 15 bands", () => {
    expect(bandEnds).toHaveLength(5 * 3 * 2);
  });

  it.each(bandEnds)("%s, %s: the end %s is told apart from the rates just beside it", (goal, experience, end, band) => {
    const range = activeTargets(goal, experience).trendWeightChangePercentPerWeek;
    const expected = (percent: number) => {
      if (band.exclusive ? percent <= band.min : percent < band.min) return "below";
      return (band.exclusive ? percent >= band.max : percent > band.max) ? "above" : "within";
    };
    for (const offset of [-0.004, -0.002, -0.000_01, 0, 0.000_01, 0.002, 0.004]) {
      const percent = end + offset;
      // Several body weights, as each rounds differently on the way from kg to %.
      for (const trendKg of [51.3, 63.7, 80, 80.2, 123.45]) {
        const rate = trendWeightRate((percent / 100) * trendKg, trendKg, range);
        const probed = `${percent}% of ${trendKg} kg`;
        expect([probed, rate.standing]).toEqual([probed, expected(percent)]);
        // The figure shown reads as an end only for a rate on that end, and else on the rate's own side of it.
        const sidesOf = (value: number, boundary: number) => (boundary === end ? Math.sign(offset) : Math.sign(value - boundary));
        expect([probed, Math.sign(rate.percent - band.min), Math.sign(rate.percent - band.max)]).toEqual([
          probed,
          sidesOf(percent, band.min),
          sidesOf(percent, band.max),
        ]);
      }
    }
  });

  // From the Weigh-ins themselves, where kg arithmetic leaves noise on a rate that is exactly on an end.
  it.each([
    ["kg", 79.8, 80, 0.25, "above"],
    ["kg", 80.2, 80, -0.25, "below"],
    ["lb", 399, 400, 0.25, "above"],
    ["lb", 401, 400, -0.25, "below"],
    ["kg", 80, 80.2, 0.249, "within"],
  ] as const)(
    "Weigh-ins in %s of %s then %s a week later change by %s percent, %s a maintenance band",
    (unit, first, then, percent, standing) => {
      const points = trendWeight(
        [first, then].map((weight, i) => ({ weightKg: displayToKg(weight, unit), recordedAt: new Date(2026, 2, 1 + 7 * i, 8).getTime() })),
      );
      // Each Weigh-in alone in its 7 days, so each is its own Trend Weight.
      const range = activeTargets("General Fitness", "advanced").trendWeightChangePercentPerWeek;
      expect(trendWeightRate(weeklyTrendChangeKg(points)!, points.at(-1)!.trendKg, range)).toEqual({ percent, standing });
    },
  );
});

// From main (#142): every Sources key of the reps and rest targets is on the research document's list.
describe("Goal Profile targets", () => {
  const [, sourcesList = ""] = approved.split("\n## Sources\n");
  const known = [...sourcesList.matchAll(/^- ([^:]+):/gm)].map((m) => m[1]);
  const targets = Object.entries(GOAL_PROFILE_TARGETS).flatMap(([goal, { reps, restMinutes }]) => [
    { target: `${goal} reps`, sources: reps.sources },
    { target: `${goal} rest`, sources: restMinutes.sources },
  ]);

  it.each(targets)("$target cites sources on the research document's list", ({ sources }) => {
    expect(sources).not.toHaveLength(0);
    expect(sources.filter((s) => !known.includes(s))).toEqual([]);
  });
});
