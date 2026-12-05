import { describe, expect, it } from "vitest";
import { defaultSetPrescription, measureFor, setPrescriptionProblems, type SetPrescription } from "./set-prescription";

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
  const valid: SetPrescription = { sets: 3, measure: "reps", min: 8, max: 12, rir: 2, restSeconds: 120, loadKg: 60 };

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
    expect(setPrescriptionProblems({ ...valid, measure: "km", min: 0.5, max: 1.5 })).toEqual([]);
    expect(setPrescriptionProblems({ ...valid, measure: "km", min: 0, max: 1.5 })).toEqual(["km must be above 0"]);
  });

  it("keeps RIR to whole numbers 0-5, rest to whole seconds and load to zero or more", () => {
    expect(setPrescriptionProblems({ ...valid, rir: 0 })).toEqual([]);
    expect(setPrescriptionProblems({ ...valid, rir: 5 })).toEqual([]);
    expect(setPrescriptionProblems({ ...valid, rir: 6 })).toEqual(["RIR must be a whole number from 0 to 5"]);
    expect(setPrescriptionProblems({ ...valid, rir: -1 })).toEqual(["RIR must be a whole number from 0 to 5"]);
    expect(setPrescriptionProblems({ ...valid, restSeconds: -5 })).toEqual(["rest must be whole seconds from 0"]);
    expect(setPrescriptionProblems({ ...valid, restSeconds: 0 })).toEqual([]);
    expect(setPrescriptionProblems({ ...valid, loadKg: -1 })).toEqual(["load must be 0 or more"]);
    expect(setPrescriptionProblems({ ...valid, loadKg: Number.NaN })).toEqual(["load must be 0 or more"]);
  });

  it("rejects an unknown measure", () => {
    expect(setPrescriptionProblems({ ...valid, measure: "miles" as never })).toEqual(["unknown measure: miles"]);
  });
});
