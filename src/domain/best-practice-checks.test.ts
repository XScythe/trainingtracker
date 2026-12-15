import { describe, expect, it } from "vitest";
import { programChecks, type CheckedExercise, type CheckedSlot } from "./best-practice-checks";
import { activeTargets } from "./goal-profile-targets";

/**
 * Hypertrophy, intermediate (the approved tables): reps 6–15, 10–20 Hard Sets per muscle per week, rest 2–3 min, cardio
 * 60–150 moderate minutes, Trend Weight +0.25 to +0.5 % a week.
 */
const targets = activeTargets("Hypertrophy", "intermediate");

const exercise = (overrides: Partial<CheckedExercise> = {}): CheckedExercise => ({
  name: "Bench Press",
  primaryMuscles: ["chest"],
  secondaryMuscles: ["triceps"],
  movementPattern: "horizontal push",
  loadType: "external",
  ...overrides,
});

const EXERCISES: Record<string, CheckedExercise> = {
  bench: exercise(),
  curl: exercise({ name: "Curl", primaryMuscles: ["biceps"], secondaryMuscles: [], movementPattern: "isolation" }),
  wrist: exercise({ name: "Wrist Curl", primaryMuscles: ["forearms"], secondaryMuscles: [], movementPattern: "isolation" }),
  rower: exercise({ name: "Rowing", primaryMuscles: ["quadriceps"], movementPattern: "cardio", loadType: "time" }),
  plank: exercise({ name: "Plank", primaryMuscles: ["abdominals"], secondaryMuscles: [], loadType: "time" }),
};
const exerciseOf = (id: string) => EXERCISES[id] ?? null;

const slot = (
  exerciseId: string,
  overrides: Partial<Omit<CheckedSlot, "measure" | "min" | "max">> = {},
  reps: [number, number] = [8, 12],
) =>
  ({
    exerciseId,
    supersetId: null,
    sets: 3,
    measure: "reps",
    min: reps[0],
    max: reps[1],
    restSeconds: 150,
    ...overrides,
  }) satisfies CheckedSlot;

const project = (slots: CheckedSlot[], goal = targets) => programChecks(slots, exerciseOf, goal);
const muscle = (name: string, slots: CheckedSlot[]) => project(slots).hardSets.find((m) => m.muscle === name);
const textsOf = (slots: CheckedSlot[], check: string) =>
  project(slots)
    .insights.filter((i) => i.check === check)
    .map((i) => i.text);

describe("Hard Sets per muscle of a Program", () => {
  it("adds up the sets of every Exercise Slot for its primary muscles only, and says how many to add under the range", () => {
    const chest = muscle("chest", [slot("bench"), slot("bench", { sets: 4 })]);
    expect(chest).toMatchObject({ sets: 7 });
    expect(chest?.insight).toMatchObject({
      check: "hard-sets",
      standing: "under",
      text: "chest: 7 Hard Sets a week, Hypertrophy target 10–20: add 3",
    });
    // The triceps only assist in a bench press: no prime-mover set, so it is as far under as can be.
    expect(muscle("triceps", [slot("bench")])?.insight?.text).toBe("triceps: 0 Hard Sets a week, Hypertrophy target 10–20: add 10");
  });

  it("gives no Insight within the range, at both ends of it", () => {
    expect(muscle("chest", [slot("bench", { sets: 10 })])).toEqual({ muscle: "chest", sets: 10, insight: null });
    expect(muscle("chest", [slot("bench", { sets: 20 })])).toEqual({ muscle: "chest", sets: 20, insight: null });
  });

  it("says how many to cut over the range", () => {
    expect(muscle("chest", [slot("bench", { sets: 24 })])?.insight).toMatchObject({
      standing: "over",
      text: "chest: 24 Hard Sets a week, Hypertrophy target 10–20: cut 4",
    });
    expect(muscle("chest", [slot("bench", { sets: 1 })])?.insight?.text).toContain("chest: 1 Hard Set a week");
  });

  it("cites the source of the range and its caveat", () => {
    const insight = muscle("chest", [slot("bench")])?.insight;
    expect(insight?.citations.map((c) => c.source)).toEqual(["Schoenfeld 2017b", "Baz-Valle 2022", "Pelland 2025"]);
    const strength = programChecks([slot("bench")], exerciseOf, activeTargets("Strength", "intermediate"));
    expect(strength.hardSets.find((m) => m.muscle === "chest")?.insight?.note).toBe("partly editorial");
  });

  it("scales the range by Training Experience", () => {
    const beginner = programChecks([slot("bench", { sets: 7 })], exerciseOf, activeTargets("Hypertrophy", "beginner"));
    expect(beginner.hardSets.find((m) => m.muscle === "chest")?.insight).toBeNull();
  });

  it("flags every major muscle left out, and any other muscle only when the Program trains it", () => {
    const names = project([slot("bench")]).hardSets.map((m) => m.muscle);
    expect(names).toEqual([
      "chest",
      "lats",
      "middle back",
      "shoulders",
      "biceps",
      "triceps",
      "quadriceps",
      "hamstrings",
      "glutes",
      "calves",
      "abdominals",
    ]);
    expect(muscle("forearms", [slot("wrist")])?.insight?.text).toBe("forearms: 3 Hard Sets a week, Hypertrophy target 10–20: add 7");
  });

  it("counts no Hard Sets for a cardio Exercise", () => {
    expect(muscle("quadriceps", [slot("bench"), slot("rower")])?.sets).toBe(0);
  });

  it("projects nothing for a Program without Exercise Slots, or with only cardio ones", () => {
    expect(project([])).toEqual({ hardSets: [], insights: [] });
    expect(project([slot("rower")])).toEqual({ hardSets: [], insights: [] });
  });

  it("does not call a muscle low when an Exercise Slot's Exercise is unknown: its muscles could be those", () => {
    const { hardSets } = project([slot("gone"), slot("bench", { sets: 24 })]);
    expect(hardSets.filter((m) => m.insight?.standing === "under")).toEqual([]);
    expect(hardSets.find((m) => m.muscle === "chest")?.insight?.standing).toBe("over");
  });
});

describe("rep ranges of a Program", () => {
  it("flags a range that starts below the Goal Profile's", () => {
    expect(textsOf([slot("bench", {}, [4, 8])], "reps")).toEqual([
      "Bench Press: 4–8 reps planned, Hypertrophy target 6–15: raise the bottom to 6",
    ]);
  });

  it("flags a range that ends above the Goal Profile's", () => {
    expect(textsOf([slot("bench", {}, [12, 20])], "reps")).toEqual([
      "Bench Press: 12–20 reps planned, Hypertrophy target 6–15: lower the top to 15",
    ]);
  });

  it("names the whole range to plan when the two do not overlap", () => {
    expect(textsOf([slot("bench", {}, [3, 5])], "reps")).toEqual(["Bench Press: 3–5 reps planned, Hypertrophy target 6–15: plan 6–15"]);
    expect(textsOf([slot("bench", {}, [20, 20])], "reps")).toEqual(["Bench Press: 20 reps planned, Hypertrophy target 6–15: plan 6–15"]);
  });

  it("gives no Insight within the range, or for a hold, which counts no reps", () => {
    expect(textsOf([slot("bench", {}, [6, 15])], "reps")).toEqual([]);
    expect(textsOf([{ ...slot("plank"), measure: "seconds", min: 60, max: 90 }], "reps")).toEqual([]);
  });

  it("cites its source", () => {
    const insight = project([slot("bench", {}, [3, 5])]).insights.find((i) => i.check === "reps");
    expect(insight?.citations.map((c) => c.source)).toEqual(["Schoenfeld 2017a", "Lopez 2021", "ACSM 2009"]);
  });
});

describe("rest of a Program", () => {
  it("says how much to add to a short rest and cut from a long one", () => {
    expect(textsOf([slot("bench", { restSeconds: 60 })], "rest")).toEqual(["Bench Press: rest 1:00, Hypertrophy target 2–3 min: add 1:00"]);
    expect(textsOf([slot("bench", { restSeconds: 210 })], "rest")).toEqual([
      "Bench Press: rest 3:30, Hypertrophy target 2–3 min: cut 0:30",
    ]);
  });

  it("gives no Insight within the range, at both ends of it", () => {
    expect(textsOf([slot("bench", { restSeconds: 120 }), slot("curl", { restSeconds: 180 })], "rest")).toEqual([]);
  });

  it("says nothing about the rest in a Superset, where the other Exercise is also between two sets of one", () => {
    const superset = [slot("bench", { restSeconds: 0, supersetId: "a" }), slot("curl", { restSeconds: 60, supersetId: "a" })];
    expect(textsOf(superset, "rest")).toEqual([]);
  });

  it("cites its source, and says each thing once for two slots that say the same", () => {
    const slots = [slot("bench", { restSeconds: 60 }), slot("bench", { restSeconds: 60 })];
    const rest = project(slots).insights.filter((i) => i.check === "rest");
    expect(rest).toHaveLength(1);
    expect(rest[0]?.citations.map((c) => c.source)).toEqual(["Schoenfeld 2016", "ACSM 2009"]);
  });
});
