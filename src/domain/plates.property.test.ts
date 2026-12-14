import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { GymProfileSettings } from "./gym-profile";
import { plateCalculator, type PlateCalculation, type PlateLoad } from "./plates";
import { gymProfile, loadAround, weightUnit } from "./property-arbitraries";
import { displayToKg, formatWeight, kg } from "./units";

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** The loads a calculation names: the exact one, or the nearest below and above that exist. */
const named = (result: PlateCalculation): PlateLoad[] =>
  result.kind === "exact" ? [result.load] : [result.below, result.above].filter((l): l is PlateLoad => l !== null);

/** The fewest plates per side that make each total, by trying every stack the Gym Profile's pairs allow. */
function fewestPlates({ barbellKg, plates }: GymProfileSettings): (totalKg: number) => number {
  let stacks = [{ side: 0, plates: 0 }];
  for (const { weightKg, pairs } of plates)
    stacks = stacks.flatMap((s) => Array.from({ length: pairs + 1 }, (_, n) => ({ side: s.side + n * weightKg, plates: s.plates + n })));
  return (totalKg) => Math.min(...stacks.filter((s) => Math.abs(barbellKg + 2 * s.side - totalKg) < 1e-9).map((s) => s.plates));
}

const profileAndTarget = gymProfile.chain((generatedGymProfile) =>
  fc.tuple(fc.constant(generatedGymProfile), loadAround(generatedGymProfile.loads.barbell)),
);

/** A load typed in the user's unit, to the tenth it shows, at or around the loads the bar and plates make. */
const profileAndTyped = fc
  .tuple(profileAndTarget, weightUnit, fc.integer({ min: -1, max: 1 }))
  .map(([[generatedGymProfile, target], unit, off]) => {
    const tenths = Math.max(0, Math.round(Number(formatWeight(target, unit)) * 10) + off);
    return { generatedGymProfile, unit, tenths };
  });

/** What a calculation says, each load it names read through `as`: the exact one, or the neighbours (null when there is none). */
const said = (result: PlateCalculation, as: (totalKg: number) => number) =>
  result.kind === "exact"
    ? { exact: as(result.load.totalKg) }
    : { below: result.below && as(result.below.totalKg), above: result.above && as(result.above.totalKg) };

/** What it should say of `target`, given the loads that can be made, ascending. */
const wanted = (loads: readonly number[], target: number, same: number) => {
  const exact = loads.find((l) => Math.abs(l - target) <= same);
  return exact === undefined
    ? { below: loads.findLast((l) => l < target) ?? null, above: loads.find((l) => l > target) ?? null }
    : { exact };
};

/** A total to eight decimals, so the same load summed in another order compares equal. */
const toEight = (weight: number) => Number(weight.toFixed(8));

describe("the plate calculator, for every Gym Profile and load", () => {
  it("makes the load exactly when the bar and plates can, and else names the closest loads below and above", () => {
    fc.assert(
      fc.property(profileAndTarget, ([{ profile, loads }, target]) => {
        expect(said(plateCalculator(profile, target), toEight)).toEqual(wanted(loads.barbell.map(toEight), toEight(target), 0));
      }),
    );
  });

  it("puts on each side only plates the Gym Profile has, heaviest first, adding up to the load it names", () => {
    fc.assert(
      fc.property(profileAndTarget, ([{ profile }, target]) => {
        for (const { totalKg, perSide } of named(plateCalculator(profile, target))) {
          expect(profile.barbellKg + 2 * sum(perSide.map((p) => p.weightKg * p.count))).toBeCloseTo(totalKg, 8);
          for (const [i, { weightKg, count }] of perSide.entries()) {
            const owned = sum(profile.plates.filter((p) => p.weightKg === weightKg).map((p) => p.pairs));
            expect(count).toBeGreaterThan(0);
            expect(count).toBeLessThanOrEqual(owned);
            expect(weightKg).toBeLessThan(perSide[i - 1]?.weightKg ?? Infinity);
          }
        }
      }),
    );
  });

  it("never uses more plates than the load needs", () => {
    fc.assert(
      fc.property(profileAndTarget, ([{ profile }, target]) => {
        const fewest = fewestPlates(profile);
        for (const { totalKg, perSide } of named(plateCalculator(profile, target)))
          expect(sum(perSide.map((p) => p.count))).toBe(fewest(totalKg));
      }),
    );
  });

  it("answers a typed load by what the loads read in that unit: that number, or the closest numbers around it", () => {
    fc.assert(
      fc.property(profileAndTyped, ({ generatedGymProfile: { profile, loads }, unit, tenths }) => {
        const reads = (totalKg: number) => Math.round(Number(formatWeight(kg(totalKg), unit)) * 10);
        const result = plateCalculator(profile, displayToKg(tenths / 10, unit), unit);
        expect(said(result, reads)).toEqual(wanted(loads.barbell.map(reads), tenths, 0));
      }),
    );
  });
});
