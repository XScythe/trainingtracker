import { describe, expect, it } from "vitest";
import { displayToKg, displayToKm, distanceUnitFor, formatDistance, formatWeight, isWeightUnit, kgToDisplay, kmToDisplay } from "./units";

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

describe("distance unit conversion", () => {
  it("follows the weight unit: km for kg, miles for lb", () => {
    expect(distanceUnitFor("kg")).toBe("km");
    expect(distanceUnitFor("lb")).toBe("mi");
  });

  it("leaves km unchanged and converts stored km to miles for display", () => {
    expect(kmToDisplay(5, "kg")).toBe(5);
    expect(kmToDisplay(10, "lb")).toBeCloseTo(6.2137, 4);
    expect(kmToDisplay(0, "lb")).toBe(0);
  });

  it("converts entered miles back to km, and round-trips", () => {
    expect(displayToKm(5, "kg")).toBe(5);
    expect(displayToKm(6.2137, "lb")).toBeCloseTo(10, 3);
    expect(displayToKm(kmToDisplay(3.3, "lb"), "lb")).toBeCloseTo(3.3, 10);
  });

  it("formats stored km in the user's unit to two decimal places, without trailing zeros", () => {
    expect(formatDistance(5, "kg")).toBe("5 km");
    expect(formatDistance(2.456, "kg")).toBe("2.46 km");
    expect(formatDistance(10, "lb")).toBe("6.21 mi");
    expect(formatDistance(1.609344, "lb")).toBe("1 mi");
  });
});
