import { describe, expect, it } from "vitest";
import { LOAD_TYPES } from "./exercise-enrichment";
import {
  defaultSetPrescription,
  startingSetPrescription,
  type RepsOf,
  followLoadType,
  measureFor,
  setPrescriptionProblems,
  type SetPrescription,
  measured,
} from "./set-prescription";
import { kg, km } from "./units";

// Expected values are copied by hand from the approved tables in docs/research/goal-profile-targets.md:
// the Reps row as the rep range, and the midpoint of the Rest (min) row, to the nearest 15 s, as the rest.
const repsDefault = (goal: Parameters<typeof defaultSetPrescription>[0], experience: Parameters<typeof defaultSetPrescription>[2]) => {
  const { min, max, restSeconds } = defaultSetPrescription(goal, "external", experience);
  return { reps: [min, max], restSeconds };
};

describe("Set Prescription defaults per Goal Profile", () => {
  it("Strength: 6-10 / 3-8 / 1-6 reps; rest 2-3 / 3-5 / 3-5 min", () => {
    expect(repsDefault("Strength", "beginner")).toEqual({ reps: [6, 10], restSeconds: 150 });
    expect(repsDefault("Strength", "intermediate")).toEqual({ reps: [3, 8], restSeconds: 240 });
    expect(repsDefault("Strength", "advanced")).toEqual({ reps: [1, 6], restSeconds: 240 });
  });

  it("Hypertrophy: 6-15 / 6-15 / 5-20 reps; rest 1.5-3 / 2-3 / 2-3 min", () => {
    expect(repsDefault("Hypertrophy", "beginner")).toEqual({ reps: [6, 15], restSeconds: 135 });
    expect(repsDefault("Hypertrophy", "intermediate")).toEqual({ reps: [6, 15], restSeconds: 150 });
    expect(repsDefault("Hypertrophy", "advanced")).toEqual({ reps: [5, 20], restSeconds: 150 });
  });

  it("Muscular Endurance: 12-20 / 15-25 / 15-30 reps; rest 0.5-2 min", () => {
    expect(repsDefault("Muscular Endurance", "beginner")).toEqual({ reps: [12, 20], restSeconds: 75 });
    expect(repsDefault("Muscular Endurance", "intermediate")).toEqual({ reps: [15, 25], restSeconds: 75 });
    expect(repsDefault("Muscular Endurance", "advanced")).toEqual({ reps: [15, 30], restSeconds: 75 });
  });

  it("Fat Loss: 6-15 reps; rest 1.5-3 / 2-3 / 2-3 min", () => {
    expect(repsDefault("Fat Loss", "beginner")).toEqual({ reps: [6, 15], restSeconds: 135 });
    expect(repsDefault("Fat Loss", "intermediate")).toEqual({ reps: [6, 15], restSeconds: 150 });
    expect(repsDefault("Fat Loss", "advanced")).toEqual({ reps: [6, 15], restSeconds: 150 });
  });

  it("General Fitness: 8-15 / 8-15 / 6-15 reps; rest 1-2 / 1.5-3 / 1.5-3 min", () => {
    expect(repsDefault("General Fitness", "beginner")).toEqual({ reps: [8, 15], restSeconds: 90 });
    expect(repsDefault("General Fitness", "intermediate")).toEqual({ reps: [8, 15], restSeconds: 135 });
    expect(repsDefault("General Fitness", "advanced")).toEqual({ reps: [6, 15], restSeconds: 135 });
  });

  it("prescribes three sets, no target RIR and no target load by default", () => {
    expect(defaultSetPrescription("Hypertrophy", "external", "intermediate")).toEqual({
      sets: 3,
      measure: "reps",
      min: 6,
      max: 15,
      rir: null,
      restSeconds: 150,
      loadKg: null,
    });
  });

  it("gives time-held Exercises seconds and distance Exercises km, keeping the Goal Profile's rest", () => {
    expect(defaultSetPrescription("Strength", "time", "intermediate")).toMatchObject({
      measure: "seconds",
      min: 30,
      max: 60,
      restSeconds: 240,
    });
    expect(defaultSetPrescription("Fat Loss", "distance", "beginner")).toMatchObject({ measure: "km", min: 1, max: 2, restSeconds: 135 });
  });
});

describe("Load Type measures", () => {
  it("counts reps for weighted and bodyweight Exercises, seconds for time-held and km for distance", () => {
    expect(["external", "bodyweight", "assisted", "time", "distance"].map((t) => measureFor(t as never))).toEqual([
      "reps",
      "reps",
      "reps",
      "seconds",
      "km",
    ]);
  });
});

describe("Set Prescription validation", () => {
  const valid: SetPrescription = { sets: 3, measure: "reps", min: 8, max: 12, rir: 2, restSeconds: 120, loadKg: kg(60) };

  it("accepts a complete prescription and one without RIR or load", () => {
    expect(setPrescriptionProblems(valid)).toEqual([]);
    expect(setPrescriptionProblems({ ...valid, rir: null, loadKg: null })).toEqual([]);
    expect(setPrescriptionProblems({ ...valid, min: 10, max: 10 })).toEqual([]);
  });

  it("rejects a minimum above the maximum", () => {
    expect(setPrescriptionProblems({ ...valid, min: 13, max: 12 })).toEqual(["min reps must not exceed max reps"]);
    expect(setPrescriptionProblems({ ...valid, measure: "seconds", min: 61, max: 60 })).toEqual([
      "min seconds must not exceed max seconds",
    ]);
  });

  it("needs at least one whole set and whole, positive reps and seconds", () => {
    expect(setPrescriptionProblems({ ...valid, sets: 0 })).toEqual(["sets must be a whole number from 1"]);
    expect(setPrescriptionProblems({ ...valid, sets: 2.5 })).toEqual(["sets must be a whole number from 1"]);
    expect(setPrescriptionProblems({ ...valid, min: 0 })).toEqual(["reps must be whole numbers from 1"]);
    expect(setPrescriptionProblems({ ...valid, measure: "seconds", min: 20.5, max: 30 })).toEqual(["seconds must be whole numbers from 1"]);
  });

  it("allows fractional km above zero", () => {
    expect(setPrescriptionProblems({ ...valid, measure: "km", min: km(0.5), max: km(1.5) })).toEqual([]);
    expect(setPrescriptionProblems({ ...valid, measure: "km", min: km(0), max: km(1.5) })).toEqual(["km must be above 0"]);
  });

  it("keeps RIR to whole numbers 0-5, rest to whole seconds and load to zero or more", () => {
    expect(setPrescriptionProblems({ ...valid, rir: 0 })).toEqual([]);
    expect(setPrescriptionProblems({ ...valid, rir: 5 })).toEqual([]);
    expect(setPrescriptionProblems({ ...valid, rir: 6 })).toEqual(["RIR must be a whole number from 0 to 5"]);
    expect(setPrescriptionProblems({ ...valid, rir: -1 })).toEqual(["RIR must be a whole number from 0 to 5"]);
    expect(setPrescriptionProblems({ ...valid, restSeconds: -5 })).toEqual(["rest must be whole seconds from 0"]);
    expect(setPrescriptionProblems({ ...valid, restSeconds: 0 })).toEqual([]);
    expect(setPrescriptionProblems({ ...valid, loadKg: kg(-1) })).toEqual(["load must be 0 or more"]);
    expect(setPrescriptionProblems({ ...valid, loadKg: kg(Number.NaN) })).toEqual(["load must be 0 or more"]);
  });

  it("rejects an unknown measure", () => {
    expect(setPrescriptionProblems({ ...valid, measure: "miles" as never })).toEqual(["unknown measure: miles"]);
  });
});

describe("a Set Prescription following its Exercise's Load Type", () => {
  /** A prescription the user edited away from every default, written for `loadType`. */
  const edited = (loadType: (typeof LOAD_TYPES)[number]): SetPrescription => ({
    sets: 5,
    ...measured(measureFor(loadType), { min: 4, max: 7 }),
    rir: 1,
    restSeconds: 200,
    loadKg: measureFor(loadType) === "reps" ? kg(42.5) : null,
  });
  const transitions = LOAD_TYPES.flatMap((from) => LOAD_TYPES.filter((to) => to !== from).map((to) => [from, to] as const));

  it("covers all 20 directed changes between the five Load Types", () => {
    expect(transitions).toHaveLength(20);
  });

  it.each(transitions)("%s to %s: keeps sets, RIR and rest; keeps the range only in the same measure; drops the load", (from, to) => {
    const followed = followLoadType(edited(from), from, to, "Strength", "intermediate");
    const defaults = defaultSetPrescription("Strength", to, "intermediate");
    const sameMeasure = measureFor(from) === measureFor(to);
    expect(followed).toEqual({
      sets: 5,
      measure: measureFor(to),
      min: sameMeasure ? 4 : defaults.min,
      max: sameMeasure ? 7 : defaults.max,
      rir: 1,
      restSeconds: 200,
      loadKg: null,
    });
    expect(setPrescriptionProblems(followed)).toEqual([]);
  });

  it.each(LOAD_TYPES)("%s to itself: keeps everything", (loadType) => {
    expect(followLoadType(edited(loadType), loadType, loadType, "Strength", "intermediate")).toEqual(edited(loadType));
  });

  describe("without a Goal Profile (its Workout Template or Program is gone)", () => {
    const all = LOAD_TYPES.flatMap((from) => LOAD_TYPES.map((to) => [from, to] as const));

    it("covers all 25 ordered pairs of Load Types", () => {
      expect(all).toHaveLength(25);
    });

    /** What the policy is without a Goal Profile: the same as with one, except a range in a new measure has nothing to start from. */
    const expected = (from: (typeof LOAD_TYPES)[number], to: (typeof LOAD_TYPES)[number]) => {
      if (from === to) return edited(from);
      return measureFor(from) === measureFor(to) ? { ...edited(from), measure: measureFor(to), loadKg: null } : null;
    };

    it.each(all)("%s to %s: the same policy as with one, except a range in a new measure has nothing to start from", (from, to) => {
      expect(followLoadType(edited(from), from, to, null, "intermediate")).toEqual(expected(from, to));
    });

    it.each(all.filter(([from, to]) => measureFor(from) === measureFor(to)))(
      "%s to %s: exactly what it does with a Goal Profile",
      (from, to) => {
        expect(followLoadType(edited(from), from, to, null, "intermediate")).toEqual(
          followLoadType(edited(from), from, to, "Strength", "intermediate"),
        );
      },
    );

    it("clears the load when only the Load Type changes inside the reps measure", () => {
      expect(followLoadType(edited("external"), "external", "bodyweight", null, "beginner")).toMatchObject({
        min: 4,
        max: 7,
        loadKg: null,
      });
      expect(followLoadType(edited("assisted"), "assisted", "external", null, "beginner")).toMatchObject({ min: 4, max: 7, loadKg: null });
    });
  });

  it("starts a range in a new measure from the Goal Profile and Training Experience", () => {
    expect(followLoadType(edited("time"), "time", "external", "Muscular Endurance", "beginner")).toMatchObject({ min: 12, max: 20 });
    expect(followLoadType(edited("external"), "external", "distance", "Muscular Endurance", "beginner")).toMatchObject({ min: 1, max: 2 });
  });
});

describe("the edges of a Set Prescription", () => {
  const kilometres = { sets: 1, measure: "km", min: km(1), max: km(2), rir: null, restSeconds: 0, loadKg: null } satisfies SetPrescription;

  it.each([0, Number.NaN])("rejects a km range whose top is %s", (max) => {
    expect(setPrescriptionProblems({ ...kilometres, max: km(max) })).toContain("km must be above 0");
  });

  it("allows a load of 0", () => {
    expect(setPrescriptionProblems({ ...kilometres, loadKg: kg(0) })).toEqual([]);
  });
});

describe("startingSetPrescription", () => {
  const start = (exercise: RepsOf) => {
    const { min, max } = startingSetPrescription("Hypertrophy", exercise, "intermediate");
    return [min, max];
  };

  it("plans more reps for what only moves a part of the body, whose load cannot be raised", () => {
    expect(start({ loadType: "bodyweight", primaryMuscles: ["abdominals"] })).toEqual([15, 30]);
    expect(start({ loadType: "bodyweight", primaryMuscles: ["glutes"] })).toEqual([15, 30]);
  });

  it("plans those reps for each side where a set takes the sides in turn", () => {
    expect(start({ loadType: "bodyweight", primaryMuscles: ["abdominals"], alternating: true })).toEqual([30, 60]);
    expect(start({ loadType: "external", primaryMuscles: ["biceps"], alternating: true })).toEqual([6, 15]);
  });

  it("keeps the Goal Profile's reps for what is loaded, hangs from a bar or moves the whole body, and the time of a hold", () => {
    expect(start({ loadType: "external", primaryMuscles: ["abdominals"] })).toEqual([6, 15]);
    expect(start({ loadType: "bodyweight", primaryMuscles: ["abdominals"], requiredEquipment: ["pull-up bar"] })).toEqual([6, 15]);
    expect(start({ loadType: "bodyweight", primaryMuscles: ["lats"] })).toEqual([6, 15]);
    expect(start({ loadType: "time", primaryMuscles: ["abdominals"] })).toEqual([30, 60]);
  });
});
