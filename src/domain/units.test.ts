import { describe, expect, it } from "vitest";
import { displayToKg, formatWeight, isWeightUnit, kgToDisplay } from "./units";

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
