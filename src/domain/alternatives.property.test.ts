import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { alternativesFor, type AlternativeCandidate } from "./alternatives";
import { supportsExercise } from "./exercise-metadata";

const TAGS = ["barbell", "e-z curl bar", "dumbbell", "machine", "cable", "other", "bands"];
const muscles = fc.subarray(["chest", "triceps", "shoulders", "lats"]);

const exercise = fc.record({
  requiredEquipment: fc.subarray(TAGS, { maxLength: 2 }),
  movementPattern: fc.constantFrom("horizontal push", "vertical pull", "isolation"),
  primaryMuscles: muscles.filter((m) => m.length > 0),
  secondaryMuscles: muscles,
  excluded: fc.boolean(),
});

const library = fc
  .array(exercise, { minLength: 1, maxLength: 8 })
  .map((all): AlternativeCandidate[] => all.map((e, i) => ({ ...e, id: `exercise-${i}`, name: `Exercise ${i}`, equipment: null })));

describe("Alternatives, for every Exercise library and Gym Profile", () => {
  it("are other Exercises, not Excluded, that the Gym Profile supports and that share a primary muscle", () => {
    fc.assert(
      fc.property(library, fc.subarray(TAGS), (all, equipment) => {
        const [from] = all;
        const { samePattern, sameMuscles } = alternativesFor(from, all, { equipment });
        for (const e of sameMuscles) {
          expect(e.id).not.toBe(from.id);
          expect(e.excluded).toBe(false);
          expect(supportsExercise({ equipment }, e)).toBe(true);
          expect(e.primaryMuscles.some((m) => from.primaryMuscles.includes(m))).toBe(true);
        }
        for (const e of samePattern) {
          expect(sameMuscles).toContain(e);
          expect(e.movementPattern).toBe(from.movementPattern);
        }
      }),
    );
  });
});
