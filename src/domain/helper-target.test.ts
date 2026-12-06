import { describe, expect, it } from "vitest";
import { helperTarget } from "./helper-target";
import { displayToKg } from "./units";

describe("helperTarget", () => {
  const typedCases = [
    ["blank", "", { kind: "none" }],
    ["spaces only", "   ", { kind: "none" }],
    ["positive", "100", { kind: "load", kg: 100, shown: 100 }],
    ["zero", "0", { kind: "load", kg: 0, shown: 0 }],
    ["0.0", "0.0", { kind: "load", kg: 0, shown: 0 }],
    ["text", "abc", { kind: "invalid" }],
    ["negative", "-5", { kind: "invalid" }],
    ["a decimal comma", "62,5", { kind: "invalid" }],
    ["infinite", "1e999", { kind: "invalid" }],
  ] as const;

  it.each(typedCases)("%s typed with no prescription in kg", (_name, typed, expected) => {
    expect(helperTarget(typed, "kg", null)).toEqual(expected);
  });

  it.each(typedCases.filter(([, typed]) => typed.trim() !== ""))(
    "%s typed beats a 60 kg prescription, in kg and lb, and never falls back to it",
    (_name, typed, expected) => {
      expect(helperTarget(typed, "kg", 60)).toEqual(expected);
      const inLb = helperTarget(typed, "lb", 60);
      expect(inLb.kind).toBe(expected.kind);
    },
  );

  it("falls back to the prescription only while the field is blank, shown as the card shows it", () => {
    expect(helperTarget("", "kg", 60)).toEqual({ kind: "load", kg: 60, shown: 60 });
    expect(helperTarget("  ", "lb", 60)).toEqual({ kind: "load", kg: 60, shown: 132.3 });
    expect(helperTarget("", "kg", 0)).toEqual({ kind: "load", kg: 0, shown: 0 });
  });

  it("has no target for a blank field when the prescription is absent or not a load", () => {
    for (const p of [null, Number.NaN, -1, Infinity]) expect(helperTarget("", "kg", p)).toEqual({ kind: "none" });
  });

  it("converts a typed lb load to kg", () => {
    expect(helperTarget("225", "lb", 60)).toEqual({ kind: "load", kg: displayToKg(225, "lb"), shown: 225 });
  });
});
