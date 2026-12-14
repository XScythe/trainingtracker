import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LOAD_TYPES } from "./exercise-enrichment";
import { sessionReport, type ReportExercise, type ReportSession } from "./session-report";
import { SET_TYPES } from "./set-log";
import { measureFor, measured } from "./set-prescription";
import { kg } from "./units";

const exercise: fc.Arbitrary<ReportExercise> = fc
  .tuple(fc.constantFrom("squat", "bench", "row"), fc.constantFrom(...LOAD_TYPES))
  .chain(([exerciseId, loadType]) =>
    fc
      .array(
        fc.record({
          setType: fc.constantFrom(...SET_TYPES),
          measure: fc.constant(measureFor(loadType)),
          amount: fc.integer({ min: 1, max: 100 }),
          loadKg: fc.option(fc.double({ min: 0, max: 300, noNaN: true }).map(kg)),
        }),
        { maxLength: 5 },
      )
      .map((sets) => ({
        exerciseId,
        exerciseName: exerciseId,
        loadType,
        setLogs: sets.map(({ measure, amount, ...set }) => ({ ...set, ...measured(measure, { amount }) })),
      })),
  );

const session: fc.Arbitrary<ReportSession> = fc
  .array(exercise, { maxLength: 5 })
  .map((exercises) => ({ workoutTemplateId: "template", startedAt: 0, endedAt: 3_600_000, exercises }));

const bodyWeight = fc.option(fc.double({ min: 40, max: 150, noNaN: true }).map(kg));

const withoutWarmUps = (s: ReportSession): ReportSession => ({
  ...s,
  exercises: s.exercises.map((e) => ({ ...e, setLogs: e.setLogs.filter((l) => l.setType !== "warm-up") })),
});

describe("the Session Report, for every Session", () => {
  it("counts Hard Sets only, whatever the warm-up sets of either Session were", () => {
    fc.assert(
      fc.property(session, session, bodyWeight, (now, previous, bodyWeightKg) => {
        expect(sessionReport(now, previous, bodyWeightKg)).toEqual(
          sessionReport(withoutWarmUps(now), withoutWarmUps(previous), bodyWeightKg),
        );
        expect(sessionReport(now, previous, bodyWeightKg).hardSets).toBe(withoutWarmUps(now).exercises.flatMap((e) => e.setLogs).length);
      }),
    );
  });

  it("calls a Session that repeats the previous one neither better nor worse", () => {
    fc.assert(
      fc.property(session, bodyWeight, (performed, bodyWeightKg) => {
        const verdicts = sessionReport(performed, performed, bodyWeightKg).exercises.flatMap((e) => [
          e.comparison?.load?.verdict ?? "same",
          e.comparison?.amount?.verdict ?? "same",
        ]);
        expect(verdicts.filter((v) => v !== "same")).toEqual([]);
      }),
    );
  });
});
