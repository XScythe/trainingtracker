import { describe, expect, it } from "vitest";
import { LOAD_TYPES } from "./exercise-enrichment";
import { measureFor } from "./set-prescription";
import { SET_TYPES, setLogProblems, type SetLogInput } from "./set-log";

const working = (overrides: Partial<SetLogInput> = {}): SetLogInput => ({
  setType: "working",
  measure: "reps",
  amount: 8,
  loadKg: 60,
  rir: null,
  ...overrides,
});

describe("setLogProblems", () => {
  it("accepts a working set of reps at a load, with or without RIR", () => {
    expect(setLogProblems(working(), "external")).toEqual([]);
    expect(setLogProblems(working({ rir: 0 }), "external")).toEqual([]);
    expect(setLogProblems(working({ rir: 5 }), "external")).toEqual([]);
  });

  it("accepts every Set Type", () => {
    for (const setType of ["warm-up", "working", "drop", "failure"] as const)
      expect(setLogProblems(working({ setType }), "external")).toEqual([]);
  });

  it("rejects an unknown Set Type", () => {
    expect(setLogProblems(working({ setType: "amrap" as never }), "external")).toEqual(["unknown Set Type: amrap"]);
  });

  it("allows a zero load, never a negative one", () => {
    expect(setLogProblems(working({ loadKg: 0 }), "external")).toEqual([]);
    expect(setLogProblems(working({ loadKg: -5 }), "external")).toEqual(["load must be 0 or more"]);
    expect(setLogProblems(working({ loadKg: Number.NaN }), "external")).toEqual(["load must be 0 or more"]);
  });

  it("needs a load for an external-weight Exercise, whatever the Set Type", () => {
    for (const setType of SET_TYPES) {
      expect(setLogProblems(working({ setType, loadKg: null }), "external")).toEqual(["load is required"]);
      expect(setLogProblems(working({ setType, loadKg: 0 }), "external")).toEqual([]);
    }
  });

  it("allows no load for every other Load Type: no added load, no assistance, a hold or a distance without one", () => {
    const loadless = LOAD_TYPES.filter((t) => t !== "external");
    expect(loadless).toEqual(["bodyweight", "assisted", "time", "distance"]);
    for (const loadType of loadless) {
      for (const setType of SET_TYPES) {
        expect(setLogProblems(working({ setType, measure: measureFor(loadType), amount: 5, loadKg: null }), loadType)).toEqual([]);
      }
    }
  });

  it("needs whole reps or seconds from 1, and km above 0", () => {
    expect(setLogProblems(working({ amount: 0 }), "external")).toEqual(["reps must be a whole number from 1"]);
    expect(setLogProblems(working({ amount: 7.5 }), "external")).toEqual(["reps must be a whole number from 1"]);
    expect(setLogProblems(working({ measure: "seconds", amount: 45 }), "time")).toEqual([]);
    expect(setLogProblems(working({ measure: "seconds", amount: Number.NaN }), "time")).toEqual(["seconds must be a whole number from 1"]);
    expect(setLogProblems(working({ measure: "km", amount: 2.4 }), "distance")).toEqual([]);
    expect(setLogProblems(working({ measure: "km", amount: 0 }), "distance")).toEqual(["km must be above 0"]);
  });

  it("limits RIR to whole numbers from 0 to 5", () => {
    expect(setLogProblems(working({ rir: 6 }), "external")).toEqual(["RIR must be a whole number from 0 to 5"]);
    expect(setLogProblems(working({ rir: -1 }), "external")).toEqual(["RIR must be a whole number from 0 to 5"]);
    expect(setLogProblems(working({ rir: 1.5 }), "external")).toEqual(["RIR must be a whole number from 0 to 5"]);
  });
});
