import { describe, expect, it } from "vitest";
import { displayToKg, enteredLoadKg, formatWeight, isWeightUnit, kgToDisplay } from "./units";

describe("weight unit conversion", () => {
  it("leaves kg unchanged", () => {
    expect(kgToDisplay(100, "kg")).toBe(100);
    expect(displayToKg(100, "kg")).toBe(100);
  });

  it("converts stored kg to lb for display", () => {
    expect(kgToDisplay(100, "lb")).toBeCloseTo(220.462, 3);
    expect(kgToDisplay(0, "lb")).toBe(0);
  });

  it("converts entered lb back to kg", () => {
    expect(displayToKg(225, "lb")).toBeCloseTo(102.058, 3);
  });

  it("round-trips", () => {
    expect(displayToKg(kgToDisplay(82.5, "lb"), "lb")).toBeCloseTo(82.5, 10);
  });

  it("formats stored kg in the user's unit to one decimal place", () => {
    expect(formatWeight(61.23496, "lb")).toBe("135");
    expect(formatWeight(61.23496, "kg")).toBe("61.2");
    expect(formatWeight(20, "lb")).toBe("44.1");
    expect(formatWeight(0, "kg")).toBe("0");
  });

  it("recognises weight units", () => {
    expect(isWeightUnit("kg")).toBe(true);
    expect(isWeightUnit("lb")).toBe(true);
    expect(isWeightUnit("stone")).toBe(false);
    expect(isWeightUnit(null)).toBe(false);
  });
});

describe("the load a load field stands for", () => {
  it("is the stored load it was filled with while the field still reads as that load, in either unit", () => {
    for (const unit of ["kg", "lb"] as const) {
      for (const kg of [20.125, 62.55, 0.04, 100.249, 61.23496, 0]) expect(enteredLoadKg(formatWeight(kg, unit), unit, kg)).toBe(kg);
    }
  });

  it("is what was typed, converted, once it reads differently or was never filled", () => {
    expect(enteredLoadKg("20.2", "kg", 20.125)).toBe(20.2);
    expect(enteredLoadKg("20.10", "kg", 20.125)).toBe(20.1);
    expect(enteredLoadKg("135", "lb", null)).toBeCloseTo(61.235, 3);
    // The same digits in the other unit are another load.
    expect(enteredLoadKg(formatWeight(20.125, "kg"), "lb", 20.125)).toBeCloseTo(9.117, 3);
  });

  it("is none when blank, and not a number when unreadable", () => {
    expect(enteredLoadKg("", "kg", 20)).toBeNull();
    expect(enteredLoadKg("  ", "lb", null)).toBeNull();
    expect(enteredLoadKg("heavy", "kg", 20)).toBeNaN();
  });
});
