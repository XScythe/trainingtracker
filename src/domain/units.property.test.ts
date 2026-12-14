import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { weightUnit } from "./property-arbitraries";
import {
  displayToKg,
  displayToKm,
  enteredLoadKg,
  formatDistanceAmount,
  formatWeight,
  kgToDisplay,
  kmToDisplay,
  shownWeight,
  type WeightUnit,
  km,
  kg,
} from "./units";

const weight = fc.double({ min: 0, max: 2000, noNaN: true });
const kilometres = fc.double({ min: 0, max: 1000, noNaN: true });
const ascending = (amount: fc.Arbitrary<number>) => fc.tuple(amount, amount).map(([a, b]) => (a <= b ? [a, b] : [b, a]));

/** A displayed distance as a number to order by: "<0.01" is above none and below a hundredth. */
const distanceShown = (amountKm: number, unit: WeightUnit) => {
  const text = formatDistanceAmount(km(amountKm), unit);
  return text === "<0.01" ? 0.005 : Number(text);
};

describe("weight unit conversion, for every load", () => {
  it("returns the load after kg → the user's unit → kg", () => {
    fc.assert(
      fc.property(weight, weightUnit, (load, unit) => {
        expect(displayToKg(kgToDisplay(kg(load), unit), unit)).toBeCloseTo(load, 9);
      }),
    );
  });

  it("reads a displayed load back within half a tenth of the unit, and displays it the same again", () => {
    fc.assert(
      fc.property(weight, weightUnit, (load, unit) => {
        const back = enteredLoadKg(formatWeight(kg(load), unit), unit, null)!;
        expect(Math.abs(kgToDisplay(back, unit) - kgToDisplay(kg(load), unit))).toBeLessThanOrEqual(0.05 + 1e-9);
        expect(formatWeight(back, unit)).toBe(formatWeight(kg(load), unit));
      }),
    );
  });

  it("keeps the stored load of a field that still reads as it was filled", () => {
    fc.assert(
      fc.property(weight, weightUnit, (load, unit) => {
        expect(enteredLoadKg(formatWeight(kg(load), unit), unit, kg(load))).toBe(load);
      }),
    );
  });

  it("shows a load typed to the tenth it read as with that same number", () => {
    fc.assert(
      fc.property(weight, weightUnit, (load, unit) => {
        expect(shownWeight(enteredLoadKg(formatWeight(kg(load), unit), unit, null)!, unit)).toBe(shownWeight(kg(load), unit));
      }),
    );
  });

  it("is monotonic: a heavier load never converts or reads lighter", () => {
    fc.assert(
      fc.property(ascending(weight), weightUnit, ([lighter, heavier], unit) => {
        expect(kgToDisplay(kg(lighter), unit)).toBeLessThanOrEqual(kgToDisplay(kg(heavier), unit));
        expect(displayToKg(lighter, unit)).toBeLessThanOrEqual(displayToKg(heavier, unit));
        expect(Number(formatWeight(kg(lighter), unit))).toBeLessThanOrEqual(Number(formatWeight(kg(heavier), unit)));
      }),
    );
  });
});

describe("distance unit conversion, for every distance", () => {
  it("returns the distance after km → the user's unit → km", () => {
    fc.assert(
      fc.property(kilometres, weightUnit, (distance, unit) => {
        expect(displayToKm(kmToDisplay(km(distance), unit), unit)).toBeCloseTo(distance, 9);
      }),
    );
  });

  it("reads within half a hundredth of the unit, and never reads a covered distance as none", () => {
    fc.assert(
      fc.property(kilometres, weightUnit, (distance, unit) => {
        const text = formatDistanceAmount(km(distance), unit);
        const exact = kmToDisplay(km(distance), unit);
        expect(text === "<0.01" ? exact < 0.005 : Math.abs(Number(text) - exact) <= 0.005 + 1e-9).toBe(true);
        expect(distance > 0 && text === "0").toBe(false);
      }),
    );
  });

  it("is monotonic: a longer distance never converts or reads shorter", () => {
    fc.assert(
      fc.property(ascending(kilometres), weightUnit, ([shorter, longer], unit) => {
        expect(kmToDisplay(km(shorter), unit)).toBeLessThanOrEqual(kmToDisplay(km(longer), unit));
        expect(displayToKm(shorter, unit)).toBeLessThanOrEqual(displayToKm(longer, unit));
        expect(distanceShown(shorter, unit)).toBeLessThanOrEqual(distanceShown(longer, unit));
      }),
    );
  });
});
