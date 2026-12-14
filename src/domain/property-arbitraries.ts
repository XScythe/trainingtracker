/**
 * Test support for the `*.property.test.ts` files: fast-check arbitraries of Gym Profiles and loads, with the loads each
 * Gym Profile can make worked out by brute force, independently of the modules under test.
 */
import * as fc from "fast-check";
import { presetSettings, type AchievableLoads, type GymProfileSettings } from "./gym-profile";
import { displayToKg, kg, WEIGHT_UNITS, type Kg, type WeightUnit } from "./units";

export const weightUnit: fc.Arbitrary<WeightUnit> = fc.constantFrom(...WEIGHT_UNITS);

const inLb = (...values: number[]) => values.map((v) => displayToKg(v, "lb"));

const barKg = fc.constantFrom(5, 7.5, 10, 15, 20, 25, ...inLb(15, 33, 35, 45, 55)).map(kg);
const plateKg = fc.constantFrom(0.25, 0.5, 1, 1.25, 2, 2.5, 5, 10, 15, 20, 25, ...inLb(1.25, 2.5, 5, 10, 25, 35, 45)).map(kg);
const stepKg = fc.constantFrom(0.5, 1, 1.25, 2, 2.5, 4, 5, 10, ...inLb(2.5, 5, 10, 15)).map(kg);

/** Dumbbells or a machine stack: `count` loads, one `step` apart; the maximum may fall short of one step more. */
export interface Stack {
  step: Kg;
  count: number;
  beyond: number;
}
const stack: fc.Arbitrary<Stack> = fc.record({ step: stepKg, count: fc.integer({ min: 0, max: 30 }), beyond: fc.constantFrom(0, 0.5) });

export interface GeneratedGymProfile {
  profile: GymProfileSettings;
  /** Every load in kg each kind of the Gym Profile's Equipment makes, ascending. */
  loads: AchievableLoads;
}

/** Every total the bar and plates make: each count of each plate from none to the pairs owned, on both sides. */
function barbellTotals({ barbellKg, plates }: Pick<GymProfileSettings, "barbellKg" | "plates">): Kg[] {
  let sides = [0];
  for (const { weightKg, pairs } of plates) sides = sides.flatMap((s) => Array.from({ length: pairs + 1 }, (_, n) => s + n * weightKg));
  const totals = sides.map((s) => barbellKg + 2 * s).sort((a, b) => a - b);
  return totals.filter((t, i) => i === 0 || t - (totals[i - 1] ?? t) > 1e-9).map(kg);
}

const multiples = (step: Kg, count: number) => Array.from({ length: count }, (_, i) => kg((i + 1) * step));

/** A Gym Profile with a barbell, dumbbells and a machine stack of these sizes, and every load each makes. */
export function gymProfileOf({
  barbellKg,
  plates,
  dumbbells,
  machine,
}: {
  barbellKg: Kg;
  plates: GymProfileSettings["plates"];
  dumbbells: Stack;
  machine: Stack;
}): GeneratedGymProfile {
  const profile: GymProfileSettings = {
    ...presetSettings("blank"),
    equipment: ["barbell", "dumbbell", "machine"],
    barbellKg,
    plates,
    dumbbellIncrementKg: dumbbells.step,
    dumbbellMaxKg: kg(dumbbells.count === 0 ? 0 : (dumbbells.count + dumbbells.beyond) * dumbbells.step),
    machineStackStepKg: machine.step,
    machineStackMaxKg: kg(machine.count === 0 ? 0 : (machine.count + machine.beyond) * machine.step),
  };
  const loads: AchievableLoads = {
    barbell: barbellTotals(profile),
    dumbbell: multiples(dumbbells.step, dumbbells.count),
    machine: multiples(machine.step, machine.count),
  };
  return { profile, loads };
}

/** A Gym Profile with a barbell, dumbbells and a machine stack, in kg or lb sizes; few enough plates to try every stack. */
export const gymProfile: fc.Arbitrary<GeneratedGymProfile> = fc
  .record({
    barbellKg: barKg,
    plates: fc.array(fc.record({ weightKg: plateKg, pairs: fc.integer({ min: 1, max: 3 }) }), { maxLength: 4 }),
    dumbbells: stack,
    machine: stack,
  })
  .map(gymProfileOf);

export const loadKind: fc.Arbitrary<keyof AchievableLoads> = fc.constantFrom("barbell", "dumbbell", "machine");

/** Loads closer than this are one load: the precision a Gym Profile's achievable loads are kept to. */
export const SAME_KG = 1e-5;

/** Pounds per kilogram, written out here so that the oracle reads nothing from the code under test. */
const LB = 2.2046226218;
export const inKg = (value: number, unit: WeightUnit) => (unit === "kg" ? value : value / LB);
/** The number the Session shows for stored kg in the user's unit: to a tenth. */
export const seen = (load: number, unit: WeightUnit) => Math.round((unit === "kg" ? load : load * LB) * 10) / 10;

/**
 * A load as a Session in `unit` comes by it: stored kg as they are, or what was typed for about them, to the tenth shown or
 * to the hundredth around it.
 */
export function entered(load: number, unit: WeightUnit): fc.Arbitrary<Kg> {
  const typed = fc
    .integer({ min: -9, max: 9 })
    .map((hundredths) => inKg(Math.max(0, Number((seen(load, unit) + hundredths / 100).toFixed(2))), unit));
  return fc.oneof(fc.constant(load), fc.constant(inKg(seen(load, unit), unit)), typed).map(kg);
}

/** The first of a Gym Profile's `loads` that is heavier than `fromKg` and reads as a bigger number in the Session's `unit`. */
export function firstHeavier(loads: readonly Kg[], fromKg: number, unit: WeightUnit): Kg | undefined {
  return loads.find((l) => l > fromKg + SAME_KG && seen(l, unit) > seen(fromKg, unit));
}

/** A load in kg around a Gym Profile's loads: one of them, or any other, below, between or beyond them. */
export function loadAround(loads: readonly Kg[]): fc.Arbitrary<Kg> {
  const any = fc.double({ min: 0, max: 400, noNaN: true }).map(kg);
  return loads.length === 0 ? any : fc.oneof(fc.constantFrom(...loads), any);
}
