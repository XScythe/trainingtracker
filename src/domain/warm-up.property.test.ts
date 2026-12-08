import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { gymProfile, loadAround, loadKind, SAME_KG, typedAs, weightUnit } from "./property-arbitraries";
import { formatWeight } from "./units";
import { warmUpSets, type WarmUpExercise } from "./warm-up";

/** An external-weight Exercise loaded with that kind of Equipment, and a first working load around what it makes. */
const rampInput = fc.tuple(gymProfile, loadKind).chain(([gym, kind]) => {
  const exercise: WarmUpExercise = { loadType: "external", equipment: kind, requiredEquipment: [kind] };
  return fc.record({
    gym: fc.constant(gym),
    kind: fc.constant(kind),
    exercise: fc.constant(exercise),
    workingKg: loadAround(gym.loads[kind]),
  });
});

describe("warm-up sets, for every Gym Profile and first working load", () => {
  it("rise strictly in load, stay below the working load and take fewer reps each step", () => {
    fc.assert(
      fc.property(rampInput, ({ gym, exercise, workingKg }) => {
        const sets = warmUpSets(gym.profile, exercise, workingKg);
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
      fc.property(rampInput, ({ gym, kind, exercise, workingKg }) => {
        for (const { loadKg } of warmUpSets(gym.profile, exercise, workingKg))
          expect(gym.loads[kind].some((l) => Math.abs(l - loadKg) < SAME_KG)).toBe(true);
      }),
    );
  });

  it("start a barbell Exercise heavier than the bar with the empty bar", () => {
    fc.assert(
      fc.property(rampInput, ({ gym, kind, exercise, workingKg }) => {
        fc.pre(kind === "barbell" && workingKg > gym.profile.barbellKg + 0.1);
        const [first] = warmUpSets(gym.profile, exercise, workingKg);
        expect(first.loadKg).toBeCloseTo(gym.profile.barbellKg, 5);
        expect(first.reps).toBe(10);
      }),
    );
  });

  it("read lighter than the working load the user typed, in the unit they typed it", () => {
    fc.assert(
      fc.property(rampInput, weightUnit, ({ gym, exercise, workingKg }, unit) => {
        const typed = typedAs(workingKg, unit);
        for (const { loadKg } of warmUpSets(gym.profile, exercise, typed))
          expect(Number(formatWeight(loadKg, unit))).toBeLessThan(Number(formatWeight(typed, unit)));
      }),
    );
  });
});
