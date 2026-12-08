import { describe, expect, it } from "vitest";
import {
  displayToKg,
  displayToKm,
  distanceUnitFor,
  enteredLoadKg,
  formatDistance,
  formatDistanceAmount,
  formatWeight,
  isWeightUnit,
  kgToDisplay,
  kmToDisplay,
  readsAsTyped,
} from "./units";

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

describe("a load read as it was typed", () => {
  it("is any load showing the typed number in the unit it was typed in", () => {
    expect(readsAsTyped(displayToKg(49.6, "lb"), 22.5)).toBe(true);
    expect(readsAsTyped(4.5, displayToKg(10, "lb"))).toBe(true);
    expect(readsAsTyped(22.5, 22.5)).toBe(true);
  });

  it("is not a load showing another number, nor any load when more than one decimal place was meant", () => {
    expect(readsAsTyped(22.5, 25)).toBe(false);
    expect(readsAsTyped(displayToKg(49.6, "lb"), 25)).toBe(false);
    // 20.51 kg is a number of neither unit to one decimal place: only 20.51 kg itself would be it.
    expect(readsAsTyped(20.51, 20.5)).toBe(false);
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

  it("shows a positive distance that would round to 0 as under 0.01, whatever its size, in either unit", () => {
    for (const km of [0.0049, 0.004, 0.001, 1e-7, 1e-120, Number.MIN_VALUE]) {
      expect(formatDistance(km, "kg")).toBe("<0.01 km");
      expect(formatDistance(km, "lb")).toBe("<0.01 mi");
    }
    // 0.008 km is 0.00497 mi: it rounds to 0 in miles only.
    expect(formatDistance(0.008, "kg")).toBe("0.01 km");
    expect(formatDistance(0.008, "lb")).toBe("<0.01 mi");
  });

  it("shows the smallest distance two decimals can say as it rounds, and only zero as zero", () => {
    expect(formatDistance(0.005, "kg")).toBe("0.01 km");
    expect(formatDistance(0.00805, "lb")).toBe("0.01 mi");
    expect(formatDistance(0, "kg")).toBe("0 km");
    expect(formatDistance(0, "lb")).toBe("0 mi");
  });

  it("gives the number alone, rounded the same way, for a target range", () => {
    expect(formatDistanceAmount(1.609344, "lb")).toBe("1");
    expect(formatDistanceAmount(2, "kg")).toBe("2");
    expect(formatDistanceAmount(0.004, "lb")).toBe("<0.01");
  });
});
