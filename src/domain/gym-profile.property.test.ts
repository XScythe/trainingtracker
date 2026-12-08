import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { achievableLoadsOf, nextLoadAbove } from "./gym-profile";
import { firstHeavier, gymProfile, loadAround, loadKind, SAME_KG, typedAs, weightUnit } from "./property-arbitraries";

const profileAndLoad = fc
  .tuple(gymProfile, loadKind)
  .chain(([gym, kind]) => fc.tuple(fc.constant(gym), fc.constant(kind), loadAround(gym.loads[kind])));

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

  it("make the next load above any load the smallest heavier one the user can tell from it, or none", () => {
    fc.assert(
      fc.property(profileAndLoad, fc.option(weightUnit), ([{ profile, loads }, kind, load], typedIn) => {
        const from = typedIn === null ? load : typedAs(load, typedIn);
        const next = nextLoadAbove(profile, from, kind);
        const heavier = firstHeavier(loads[kind], from);
        // A load within the kept precision of `from` is either the same load or a hair above it.
        expect(next ?? Infinity).toBeGreaterThan(from);
        expect(next !== null && next - from >= SAME_KG).toBe(heavier !== undefined);
        expect(heavier === undefined || next! <= heavier + SAME_KG).toBe(true);
      }),
    );
  });
});
