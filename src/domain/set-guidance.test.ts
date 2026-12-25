import { describe, expect, it } from "vitest";
import type { LoadType } from "./exercise-enrichment";
import { rirAimOf, setGuidance, type RirAim } from "./set-guidance";
import type { SetPrescription } from "./set-prescription";
import { kg } from "./units";

const plan: SetPrescription = { sets: 3, measure: "reps", min: 6, max: 10, rir: null, restSeconds: 120, loadKg: null };
const two: RirAim = { least: 2, most: 2 };
const guide = (
  amount: number,
  rir: number | null,
  { loadType = "external", aim = two }: { loadType?: LoadType; aim?: RirAim | null } = {},
) =>
  setGuidance({ setType: "working", measure: "reps", amount, rir, loadKg: loadType === "external" ? kg(40) : null }, loadType, plan, aim);

describe("setGuidance", () => {
  it.each([
    ["the top of the range with reps to spare", 10, 4, { kind: "heavier" }],
    ["reps to spare inside the range", 7, 4, { kind: "more-reps", amount: 9 }],
    ["more to spare than the range has left", 9, 5, { kind: "more-reps", amount: 10 }],
    ["one rep more than planned left", 10, 3, { kind: "same" }],
    ["as many left as planned", 8, 2, { kind: "same" }],
    // New lifters guess too few, so one left is no reason to do less.
    ["fewer left than planned", 8, 1, { kind: "same" }],
    ["nothing left inside the range", 6, 0, { kind: "limit", targetRir: 2 }],
    ["nothing left short of the range", 5, 0, { kind: "lighter" }],
  ])("after %s", (_, amount, rir, expected) => expect(guide(amount, rir)).toEqual(expected));

  it("asks for reps where there is no load to change", () => {
    expect(guide(10, 4, { loadType: "bodyweight" })).toEqual({ kind: "more-reps", amount: 12 });
    expect(guide(5, 0, { loadType: "bodyweight" })).toEqual({ kind: "limit", targetRir: 2 });
  });

  it("takes a set to failure as planned where the plan leaves none", () => {
    expect(guide(8, 0, { aim: { least: 0, most: 1 } })).toEqual({ kind: "same" });
  });

  it("says nothing without an answer, a target or a Set Prescription, nor of a set RIR is not for", () => {
    const set = { setType: "working", measure: "reps", amount: 10, rir: 4, loadKg: kg(40) } as const;
    expect(guide(10, null)).toBeNull();
    expect(guide(10, 4, { aim: null })).toBeNull();
    expect(setGuidance(set, "external", null, two)).toBeNull();
    for (const setType of ["warm-up", "drop", "failure"] as const)
      expect(setGuidance({ ...set, setType }, "external", plan, two)).toBeNull();
  });
});

describe("rirAimOf", () => {
  it("is the Set Prescription's, else such that a set is light from the top of the Goal Profile's range", () => {
    expect(rirAimOf({ ...plan, rir: 1 }, "Hypertrophy", "beginner")).toEqual({ least: 1, most: 1 });
    expect(rirAimOf(plan, "Hypertrophy", "beginner")).toEqual({ least: 2, most: 2 });
    expect(rirAimOf(plan, "Hypertrophy", "intermediate")).toEqual({ least: 0, most: 1 });
    expect(rirAimOf(plan, null, "beginner")).toBeNull();
  });
});
