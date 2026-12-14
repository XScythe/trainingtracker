import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { entered, gymProfile, inKg, loadAround, loadKind, SAME_KG, seen, weightUnit } from "./property-arbitraries";
import type { WeightUnit } from "./units";
import type { GymProfileSettings } from "./gym-profile";
import { warmUpSets, type WarmUpExercise } from "./warm-up";
import { kg } from "./units";

/** The warm-ups for a stored working load, as a Set Prescription gives it to the panel. */
const ramped = (profile: GymProfileSettings, exercise: WarmUpExercise, kilos: number, unit: WeightUnit) =>
  warmUpSets(profile, exercise, { kg: kg(kilos), shown: seen(kilos, unit) }, unit);

/** An external-weight Exercise loaded with that kind of Equipment, and a first working load around what it makes. */
const rampInput = fc.tuple(gymProfile, loadKind).chain(([generatedGymProfile, kind]) => {
  const exercise: WarmUpExercise = { loadType: "external", equipment: kind, requiredEquipment: [kind] };
  return fc.record({
    generatedGymProfile: fc.constant(generatedGymProfile),
    kind: fc.constant(kind),
    exercise: fc.constant(exercise),
    workingKg: loadAround(generatedGymProfile.loads[kind]),
  });
});

describe("warm-up sets, for every Gym Profile and first working load", () => {
  it("rise strictly in load, stay below the working load and take fewer reps each step", () => {
    fc.assert(
      fc.property(rampInput, weightUnit, ({ generatedGymProfile, exercise, workingKg }, unit) => {
        const sets = ramped(generatedGymProfile.profile, exercise, workingKg, unit);
        for (const [i, set] of sets.entries()) {
          expect(set.loadKg).toBeLessThan(workingKg);
          if (i === 0) continue;
          expect(set.loadKg).toBeGreaterThan(sets[i - 1].loadKg);
          expect(set.reps).toBeLessThan(sets[i - 1].reps);
        }
      }),
    );
  });

  it("use only loads the Gym Profile can make", () => {
    fc.assert(
      fc.property(rampInput, weightUnit, ({ generatedGymProfile, kind, exercise, workingKg }, unit) => {
        for (const { loadKg } of ramped(generatedGymProfile.profile, exercise, workingKg, unit))
          expect(generatedGymProfile.loads[kind].some((l) => Math.abs(l - loadKg) < SAME_KG)).toBe(true);
      }),
    );
  });

  it("start a barbell Exercise heavier than the bar with the empty bar", () => {
    fc.assert(
      fc.property(rampInput, weightUnit, ({ generatedGymProfile, kind, exercise, workingKg }, unit) => {
        fc.pre(kind === "barbell" && workingKg > generatedGymProfile.profile.barbellKg + 0.1);
        const [first] = ramped(generatedGymProfile.profile, exercise, workingKg, unit);
        expect(first.loadKg).toBeCloseTo(generatedGymProfile.profile.barbellKg, 5);
        expect(first.reps).toBe(10);
      }),
    );
  });

  it("read lighter than the working number the panel uses, typed to any precision or from a Set Prescription", () => {
    const typed = fc.tuple(rampInput, weightUnit, fc.integer({ min: -9, max: 9 })).map(([c, unit, hundredths]) => ({
      ...c,
      unit,
      value: Math.max(0, Number((seen(c.workingKg, unit) + hundredths / 100).toFixed(2))),
    }));
    fc.assert(
      fc.property(typed, ({ generatedGymProfile, exercise, unit, value }) => {
        for (const { loadKg } of warmUpSets(generatedGymProfile.profile, exercise, { kg: kg(inKg(value, unit)), shown: value }, unit)) {
          expect(seen(loadKg, unit)).toBeLessThan(value);
          expect(loadKg).toBeLessThan(inKg(value, unit));
        }
      }),
    );
    const prescribed = fc
      .tuple(rampInput, weightUnit)
      .chain(([c, unit]) =>
        fc.record({ c: fc.constant(c), unit: fc.constant(unit), kg: entered(c.workingKg, unit === "kg" ? "lb" : "kg") }),
      );
    fc.assert(
      fc.property(prescribed, ({ c: { generatedGymProfile, exercise }, unit, kg: kilos }) => {
        for (const { loadKg } of ramped(generatedGymProfile.profile, exercise, kilos, unit))
          expect(seen(loadKg, unit)).toBeLessThan(seen(kilos, unit));
      }),
    );
  });
});
