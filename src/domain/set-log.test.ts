import { describe, expect, it } from "vitest";
import { LOAD_TYPES } from "./exercise-enrichment";
import { measureFor, measured, type Measure } from "./set-prescription";
import { SET_TYPES, setLogProblems, type SetLogInput } from "./set-log";
import { kg } from "./units";

/** What a test says differently of a fixture, its amount a plain number of the measure it names. */
type Overrides<T> = Partial<Omit<T, "measure" | "amount">> & { measure?: Measure; amount?: number };

const working = ({ measure = "reps", amount = 8, ...overrides }: Overrides<SetLogInput> = {}): SetLogInput => ({
  setType: "working",
  loadKg: kg(60),
  rir: null,
  side: null,
  ...measured(measure, { amount }),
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
    expect(setLogProblems(working({ loadKg: kg(0) }), "external")).toEqual([]);
    expect(setLogProblems(working({ loadKg: kg(-5) }), "external")).toEqual(["load must be 0 or more"]);
    expect(setLogProblems(working({ loadKg: kg(Number.NaN) }), "external")).toEqual(["load must be 0 or more"]);
  });

  it("needs a load for an external-weight Exercise, whatever the Set Type", () => {
    for (const setType of SET_TYPES) {
      expect(setLogProblems(working({ setType, loadKg: null }), "external")).toEqual(["load is required"]);
      expect(setLogProblems(working({ setType, loadKg: kg(0) }), "external")).toEqual([]);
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
    // The message names the unit the amount was typed in; only a distance amount has one to name.
    for (const amount of [0, -1, Number.NaN]) {
      expect(setLogProblems(working({ measure: "km", amount }), "distance", false, "mi")).toEqual(["mi must be above 0"]);
    }
    expect(setLogProblems(working({ measure: "km", amount: 0 }), "distance", true, "mi")).toEqual([
      "mi must be above 0",
      "side is required: left or right",
    ]);
    expect(setLogProblems(working({ amount: 0 }), "external", false, "mi")).toEqual(["reps must be a whole number from 1"]);
  });

  it("limits RIR to whole numbers from 0 to 5", () => {
    expect(setLogProblems(working({ rir: 6 }), "external")).toEqual(["RIR must be a whole number from 0 to 5"]);
    expect(setLogProblems(working({ rir: -1 }), "external")).toEqual(["RIR must be a whole number from 0 to 5"]);
    expect(setLogProblems(working({ rir: 1.5 }), "external")).toEqual(["RIR must be a whole number from 0 to 5"]);
  });
});

describe("a unilateral Exercise's Set Logs", () => {
  it("record the side, left or right, with that side's own reps and load", () => {
    expect(setLogProblems(working({ side: "left", amount: 10, loadKg: kg(20) }), "external", true)).toEqual([]);
    expect(setLogProblems(working({ side: "right", amount: 8, loadKg: kg(22.5) }), "external", true)).toEqual([]);
  });

  it("need a side", () => {
    expect(setLogProblems(working({ side: null }), "external", true)).toEqual(["side is required: left or right"]);
    expect(setLogProblems(working({ side: "both" as never }), "external", true)).toEqual(["side is required: left or right"]);
  });

  it("apply to every Load Type", () => {
    for (const loadType of LOAD_TYPES) {
      const set = working({ measure: measureFor(loadType), amount: 5, loadKg: loadType === "external" ? kg(10) : null });
      expect(setLogProblems({ ...set, side: "left" }, loadType, true)).toEqual([]);
      expect(setLogProblems(set, loadType, true)).toEqual(["side is required: left or right"]);
    }
  });

  it("are not given a side when the Exercise is not unilateral", () => {
    expect(setLogProblems(working({ side: "left" }), "external", false)).toEqual(["side is only for a unilateral Exercise"]);
    expect(setLogProblems(working({ side: "left" }), "external")).toEqual(["side is only for a unilateral Exercise"]);
    expect(setLogProblems(working({ side: null }), "external", false)).toEqual([]);
  });
});
