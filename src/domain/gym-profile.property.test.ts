import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { achievableLoadsOf, nextLoadAbove } from "./gym-profile";
import { entered, firstHeavier, gymProfile, loadAround, loadKind, SAME_KG, weightUnit } from "./property-arbitraries";

const profileAndLoad = fc
  .tuple(gymProfile, loadKind)
  .chain(([generatedGymProfile, kind]) =>
    fc.tuple(fc.constant(generatedGymProfile), fc.constant(kind), loadAround(generatedGymProfile.loads[kind])),
  );

describe("a Gym Profile's achievable loads, for every Gym Profile", () => {
  it("are every load its bar and plates, dumbbells or machine stack make, each once, ascending", () => {
    fc.assert(
      fc.property(gymProfile, loadKind, ({ profile, loads }, kind) => {
        const made = achievableLoadsOf(profile, kind);
        expect(made).toHaveLength(loads[kind].length);
        for (const [i, load] of loads[kind].entries()) expect(Math.abs(made[i] - load)).toBeLessThan(SAME_KG);
      }),
    );
  });

  it("make the next load above any load the smallest heavier one that reads heavier in the Session's unit, or none", () => {
    const fromAndUnit = fc
      .tuple(profileAndLoad, weightUnit)
      .chain(([[generatedGymProfile, kind, load], unit]) =>
        fc.tuple(fc.constant(generatedGymProfile), fc.constant(kind), entered(load, unit), fc.constant(unit)),
      );
    fc.assert(
      fc.property(fromAndUnit, ([{ profile, loads }, kind, from, unit]) => {
        const next = nextLoadAbove(profile, from, kind, unit);
        const heavier = firstHeavier(loads[kind], from, unit);
        // Infinity stands for no load, on both sides.
        expect(next ?? Infinity).toBeCloseTo(heavier ?? Infinity, 4);
      }),
    );
  });
});
