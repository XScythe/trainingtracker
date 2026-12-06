import { describe, expect, it } from "vitest";
import { setLogProblems, type SetLogInput } from "./set-log";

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
    expect(setLogProblems(working())).toEqual([]);
    expect(setLogProblems(working({ rir: 0 }))).toEqual([]);
    expect(setLogProblems(working({ rir: 5 }))).toEqual([]);
  });

  it("accepts every Set Type", () => {
    for (const setType of ["warm-up", "working", "drop", "failure"] as const) expect(setLogProblems(working({ setType }))).toEqual([]);
  });

  it("rejects an unknown Set Type", () => {
    expect(setLogProblems(working({ setType: "amrap" as never }))).toEqual(["unknown Set Type: amrap"]);
  });

  it("allows no load (a bodyweight set without added load) and a zero load, never a negative one", () => {
    expect(setLogProblems(working({ loadKg: null }))).toEqual([]);
    expect(setLogProblems(working({ loadKg: 0 }))).toEqual([]);
    expect(setLogProblems(working({ loadKg: -5 }))).toEqual(["load must be 0 or more"]);
    expect(setLogProblems(working({ loadKg: Number.NaN }))).toEqual(["load must be 0 or more"]);
  });

  it("needs whole reps or seconds from 1, and km above 0", () => {
    expect(setLogProblems(working({ amount: 0 }))).toEqual(["reps must be a whole number from 1"]);
    expect(setLogProblems(working({ amount: 7.5 }))).toEqual(["reps must be a whole number from 1"]);
    expect(setLogProblems(working({ measure: "seconds", amount: 45 }))).toEqual([]);
    expect(setLogProblems(working({ measure: "seconds", amount: Number.NaN }))).toEqual(["seconds must be a whole number from 1"]);
    expect(setLogProblems(working({ measure: "km", amount: 2.4 }))).toEqual([]);
    expect(setLogProblems(working({ measure: "km", amount: 0 }))).toEqual(["km must be above 0"]);
  });

  it("limits RIR to whole numbers from 0 to 5", () => {
    expect(setLogProblems(working({ rir: 6 }))).toEqual(["RIR must be a whole number from 0 to 5"]);
    expect(setLogProblems(working({ rir: -1 }))).toEqual(["RIR must be a whole number from 0 to 5"]);
    expect(setLogProblems(working({ rir: 1.5 }))).toEqual(["RIR must be a whole number from 0 to 5"]);
  });
});
