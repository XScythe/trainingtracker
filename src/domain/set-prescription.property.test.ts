import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LOAD_TYPES } from "./exercise-enrichment";
import { GOAL_PROFILES } from "./program";
import { followLoadType, measureFor, setPrescriptionProblems, type SetPrescription, measured } from "./set-prescription";
import { kg } from "./units";

const loadType = fc.constantFrom(...LOAD_TYPES);

/** A Set Prescription that can be saved for an Exercise of a Load Type. */
const written = loadType.chain((writtenFor) => {
  const measure = measureFor(writtenFor);
  const amount = measure === "km" ? fc.double({ min: 0.1, max: 40, noNaN: true }) : fc.integer({ min: 1, max: 600 });
  return fc
    .record({
      sets: fc.integer({ min: 1, max: 10 }),
      ends: fc.tuple(amount, amount),
      rir: fc.option(fc.integer({ min: 0, max: 5 })),
      restSeconds: fc.integer({ min: 0, max: 600 }),
      loadKg: fc.option(fc.double({ min: 0, max: 500, noNaN: true }).map(kg)),
    })
    .map(({ ends, ...rest }) => {
      const range = measured(measure, { min: Math.min(...ends), max: Math.max(...ends) });
      const prescription: SetPrescription = { ...rest, ...range };
      return { writtenFor, prescription };
    });
});

describe("a Set Prescription following its Exercise's Load Type, for every change", () => {
  it("can still be saved, in the new measure, with sets, RIR and rest carried over", () => {
    fc.assert(
      fc.property(
        written,
        loadType,
        fc.constantFrom(...GOAL_PROFILES),
        fc.constantFrom("beginner" as const, "intermediate" as const, "advanced" as const),
        ({ writtenFor, prescription }, current, goal, experience) => {
          const after = followLoadType(prescription, writtenFor, current, goal, experience);
          expect(setPrescriptionProblems(after)).toEqual([]);
          expect(after).toMatchObject({
            measure: measureFor(current),
            sets: prescription.sets,
            rir: prescription.rir,
            restSeconds: prescription.restSeconds,
          });
          // A target load means something else under another Load Type.
          expect(after.loadKg).toBe(writtenFor === current ? prescription.loadKg : null);
        },
      ),
    );
  });
});
