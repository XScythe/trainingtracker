import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { gymProfile } from "./property-arbitraries";
import { roundToIncrement } from "./rounding";

const load = fc.double({ min: -500, max: 500, noNaN: true });
/** A Gym Profile's dumbbell increment or machine stack step. */
const increment = gymProfile.chain(({ profile }) => fc.constantFrom(profile.dumbbellIncrementKg, profile.machineStackStepKg));

describe("rounding to a Gym Profile's increment, for every load", () => {
  it("gives a multiple of the increment, no further from the load than half an increment", () => {
    fc.assert(
      fc.property(load, increment, (value, step) => {
        const rounded = roundToIncrement(value, step);
        expect(rounded / step).toBeCloseTo(Math.round(rounded / step), 9);
        expect(Math.abs(rounded - value)).toBeLessThanOrEqual(step / 2 + 1e-9);
      }),
    );
  });

  it("rejects every increment that is not positive", () => {
    fc.assert(
      fc.property(load, fc.double({ max: 0, noNaN: true }), (value, step) => {
        expect(() => roundToIncrement(value, step)).toThrow(RangeError);
      }),
    );
  });
});
