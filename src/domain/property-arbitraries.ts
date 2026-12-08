/**
 * Test support for the `*.property.test.ts` files: fast-check arbitraries of Gym Profiles and loads, with the loads each
 * Gym Profile can make worked out by brute force, independently of the modules under test.
 */
import * as fc from "fast-check";
import { presetSettings, type AchievableLoads, type GymProfileSettings } from "./gym-profile";
import { displayToKg, formatWeight, WEIGHT_UNITS, type WeightUnit } from "./units";

export const weightUnit: fc.Arbitrary<WeightUnit> = fc.constantFrom(...WEIGHT_UNITS);

const inLb = (...values: number[]) => values.map((v) => displayToKg(v, "lb"));

const barKg = fc.constantFrom(5, 7.5, 10, 15, 20, 25, ...inLb(15, 33, 35, 45, 55));
const plateKg = fc.constantFrom(0.25, 0.5, 1, 1.25, 2, 2.5, 5, 10, 15, 20, 25, ...inLb(1.25, 2.5, 5, 10, 25, 35, 45));
const stepKg = fc.constantFrom(0.5, 1, 1.25, 2, 2.5, 4, 5, 10, ...inLb(2.5, 5, 10, 15));

/** Dumbbells or a machine stack: `count` loads, one `step` apart; the maximum may fall short of one step more. */
const stack = fc.record({ step: stepKg, count: fc.integer({ min: 0, max: 30 }), beyond: fc.constantFrom(0, 0.5) });

export interface GeneratedGymProfile {
  profile: GymProfileSettings;
  /** Every load in kg each kind of the Gym Profile's Equipment makes, ascending. */
  loads: AchievableLoads;
}

/** Every total the bar and plates make: each count of each plate from none to the pairs owned, on both sides. */
function barbellTotals({ barbellKg, plates }: Pick<GymProfileSettings, "barbellKg" | "plates">): number[] {
  let sides = [0];
  for (const { weightKg, pairs } of plates) sides = sides.flatMap((s) => Array.from({ length: pairs + 1 }, (_, n) => s + n * weightKg));
  const totals = sides.map((s) => barbellKg + 2 * s).sort((a, b) => a - b);
  return totals.filter((t, i) => i === 0 || t - totals[i - 1] > 1e-9);
}

const multiples = (step: number, count: number) => Array.from({ length: count }, (_, i) => (i + 1) * step);

/** A Gym Profile with a barbell, dumbbells and a machine stack, in kg or lb sizes; few enough plates to try every stack. */
export const gymProfile: fc.Arbitrary<GeneratedGymProfile> = fc
  .record({
    barbellKg: barKg,
    plates: fc.array(fc.record({ weightKg: plateKg, pairs: fc.integer({ min: 1, max: 3 }) }), { maxLength: 4 }),
    dumbbells: stack,
    machine: stack,
  })
  .map(({ barbellKg, plates, dumbbells, machine }) => {
    const profile: GymProfileSettings = {
      ...presetSettings("blank"),
      equipment: ["barbell", "dumbbell", "machine"],
      barbellKg,
      plates,
      dumbbellIncrementKg: dumbbells.step,
      dumbbellMaxKg: dumbbells.count === 0 ? 0 : (dumbbells.count + dumbbells.beyond) * dumbbells.step,
      machineStackStepKg: machine.step,
      machineStackMaxKg: machine.count === 0 ? 0 : (machine.count + machine.beyond) * machine.step,
    };
    const loads: AchievableLoads = {
      barbell: barbellTotals(profile),
      dumbbell: multiples(dumbbells.step, dumbbells.count),
      machine: multiples(machine.step, machine.count),
    };
    return { profile, loads };
  });

export const loadKind: fc.Arbitrary<keyof AchievableLoads> = fc.constantFrom("barbell", "dumbbell", "machine");

/** Loads closer than this are one load: the precision a Gym Profile's achievable loads are kept to. */
export const SAME_KG = 1e-5;

/** A load as a user enters it after reading `kg` in `unit`: the one-decimal number shown, converted back. */
export const typedAs = (kg: number, unit: WeightUnit) => displayToKg(Number(formatWeight(kg, unit)), unit);

/**
 * The first of a Gym Profile's `loads` that is heavier than `fromKg` and that the user can tell from it: where `fromKg` is a
 * number of a unit to one decimal place, as a load is typed, a load reading as that number is not another one.
 */
export function firstHeavier(loads: readonly number[], fromKg: number): number | undefined {
  const typedIn = WEIGHT_UNITS.filter((unit) => Math.abs(typedAs(fromKg, unit) - fromKg) < 1e-9);
  return loads.find((l) => l > fromKg + SAME_KG && typedIn.every((unit) => formatWeight(l, unit) !== formatWeight(fromKg, unit)));
}

/** A load in kg around a Gym Profile's loads: one of them, or any other, below, between or beyond them. */
export function loadAround(loads: readonly number[]): fc.Arbitrary<number> {
  const any = fc.double({ min: 0, max: 400, noNaN: true });
  return loads.length === 0 ? any : fc.oneof(fc.constantFrom(...loads), any);
}
