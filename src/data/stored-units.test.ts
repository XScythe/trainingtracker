import { describe, expect, it } from "vitest";
import { presetSettings } from "../domain/gym-profile";
import type { Measure } from "../domain/set-prescription";
import { formatDistance, km, kmToDisplay } from "../domain/units";
import type { AppDataApi, ExerciseSlot } from "./api";
import type { SetLog } from "./sessions";

// The `@ts-expect-error` lines are the test: `bun run typecheck` fails on any of them that stops being a type error. Nothing
// here runs against a database.
function plainNumbers(api: AppDataApi) {
  // @ts-expect-error: a Set Log's load is Kg
  api.recordSetLog("exercise", { setType: "working", measure: "reps", amount: 5, loadKg: 100, rir: null });
  // @ts-expect-error: an edited Set Log's load is Kg
  api.updateSetLog("log", { setType: "working", measure: "reps", amount: 5, loadKg: 100, rir: null });
  // @ts-expect-error: a Cardio Log's distance is Km
  api.addCardioLog("session", { exerciseId: "rowing", durationSeconds: 60, distanceKm: 5, intensity: "easy" });
  // @ts-expect-error: a Weigh-in is Kg
  api.addWeighIn({ weightKg: 80, recordedAt: 0 });
  // @ts-expect-error: a Gym Profile's increments are Kg
  api.createGymProfile({ ...presetSettings("blank"), dumbbellIncrementKg: 2.5 });
  // @ts-expect-error: a Set Prescription's load is Kg
  api.updateSetPrescription("slot", { sets: 3, measure: "reps", min: 5, max: 8, rir: null, restSeconds: 90, loadKg: 60 });
}

const set = { setType: "working", loadKg: null, rir: null } as const;
const slot = { sets: 3, rir: null, restSeconds: 90, loadKg: null } as const;

/** The writes that are given an id, and infer the measure from what it names: the entry says which it means. */
function distancesGoingIn(api: AppDataApi) {
  const shown = kmToDisplay(km(5), "lb");
  api.recordSetLog("exercise", { ...set, measure: "km", amount: km(5) });
  api.updateSetLog("log", { ...set, measure: "km", amount: km(5) });
  api.updateSetPrescription("slot", { ...slot, measure: "km", min: km(1), max: km(2) });
  // @ts-expect-error: a recorded distance is Km, not a plain number
  api.recordSetLog("exercise", { ...set, measure: "km", amount: 5 });
  // @ts-expect-error: nor one converted for display
  api.recordSetLog("exercise", { ...set, measure: "km", amount: shown });
  // @ts-expect-error: an amount says what it counts
  api.recordSetLog("exercise", { ...set, amount: shown });
  // @ts-expect-error: an edited distance is Km
  api.updateSetLog("log", { ...set, measure: "km", amount: 5 });
  // @ts-expect-error: nor one converted for display
  api.updateSetLog("log", { ...set, measure: "km", amount: shown });
  // @ts-expect-error: an edited amount says what it counts
  api.updateSetLog("log", { ...set, amount: shown });
  // @ts-expect-error: the bottom of a distance range is Km
  api.updateSetPrescription("slot", { ...slot, measure: "km", min: shown, max: km(2) });
  // @ts-expect-error: and so is the top
  api.updateSetPrescription("slot", { ...slot, measure: "km", min: km(1), max: 2 });
  // @ts-expect-error: a range says what it counts
  api.updateSetPrescription("slot", { ...slot, min: shown, max: shown });
}

/** A distance is no easier to slip in through a value that was read, or a measure that is not yet narrowed. */
function distancesGoingInIndirectly(api: AppDataApi, measure: Measure, log: SetLog, exerciseSlot: ExerciseSlot) {
  const shown = kmToDisplay(km(5), "lb");
  // @ts-expect-error: a measure that may be km takes no plain amount
  api.recordSetLog("exercise", { ...set, measure, amount: shown });
  // @ts-expect-error: nor a plain range
  api.updateSetPrescription("slot", { ...slot, measure, min: shown, max: shown });
  // @ts-expect-error: a read Set Log saved back with a converted amount
  api.updateSetLog(log.id, { ...log, amount: shown });
  // @ts-expect-error: a read Exercise Slot saved back with a converted end
  api.updateSetPrescription(exerciseSlot.id, { ...exerciseSlot, max: shown });
}

function checkLogs(logs: readonly SetLog[]) {
  for (const log of logs) {
    // @ts-expect-error: a read amount is not a distance until its measure says so
    formatDistance(log.amount, "kg");
    if (log.measure === "km") formatDistance(log.amount, "kg");
  }
}

function distancesReadOut(api: AppDataApi, exerciseSlot: ExerciseSlot) {
  checkLogs([api.recordSetLog("exercise", { ...set, measure: "km", amount: km(5) })]);
  checkLogs([api.updateSetLog("log", { ...set, measure: "km", amount: km(5) })]);
  checkLogs(api.getPreviousPerformance("exercise")?.sets ?? []);
  const session = api.getSession("session")!;
  for (const exercise of session.exercises) {
    checkLogs(exercise.setLogs);
    if (exercise.prescription?.measure === "km") formatDistance(exercise.prescription.min, "kg");
  }
  for (const performance of api.getExerciseHistory("rowing")) {
    for (const log of performance.setLogs) if (log.measure === "km") formatDistance(log.amount, "kg");
  }
  for (const read of [exerciseSlot, ...api.listExerciseSlots("template")]) {
    // @ts-expect-error: a slot's range is not a distance until its measure says so
    formatDistance(read.max, "kg");
    if (read.measure === "km") {
      formatDistance(read.min, "kg");
      formatDistance(read.max, "kg");
    }
  }
}

describe("the app data API", () => {
  it("takes stored loads and distances only as Kg and Km", () => {
    expect(plainNumbers).toBeInstanceOf(Function);
    expect(distancesGoingIn).toBeInstanceOf(Function);
    expect(distancesGoingInIndirectly).toBeInstanceOf(Function);
  });

  it("gives the distance of a Set Log and a Set Prescription back in Km", () => {
    expect(distancesReadOut).toBeInstanceOf(Function);
  });
});
