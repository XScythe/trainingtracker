import { describe, expect, it } from "vitest";
import { estimatedOneRepMaxKg } from "./estimated-one-rep-max";
import { nextLoadAbove, presetSettings } from "./gym-profile";
import { plateCalculator } from "./plates";
import type { PerformedSet } from "./progression";
import type { ComparedPerformance, ExerciseComparison, ReportSetLog } from "./session-report";
import { setLogProblems, type SetLogInput } from "./set-log";
import { defaultSetPrescription, followLoadType, setPrescriptionProblems, type SetPrescription } from "./set-prescription";
import { weighInProblems } from "./trend-weight";
import { displayToKg, displayToKm, formatDistance, formatWeight, kg, kgToDisplay, km, kmToDisplay } from "./units";

// The `@ts-expect-error` lines are the test: `bun run typecheck` fails on any of them that stops being a type error. The
// functions that hold them are never run.
const profile = presetSettings("commercial");

function plainNumbers() {
  // @ts-expect-error: a plain number is not a load
  formatWeight(100, "kg");
  // @ts-expect-error: a plain number is not a distance
  formatDistance(5, "kg");
  // @ts-expect-error: nor in a Gym Profile's next load
  nextLoadAbove(profile, 60, "barbell", "kg");
  // @ts-expect-error: nor in the plate calculator
  plateCalculator(profile, 60);
  // @ts-expect-error: nor in the Estimated 1RM
  estimatedOneRepMaxKg(100, 5);
  // @ts-expect-error: nor in a Weigh-in
  weighInProblems({ weightKg: 80, recordedAt: 0 }, 0);
  // @ts-expect-error: nor in a Gym Profile's bar
  plateCalculator({ barbellKg: 20, plates: [] }, kg(60));
  // @ts-expect-error: nor in a Gym Profile's plates
  plateCalculator({ barbellKg: kg(20), plates: [{ weightKg: 20, pairs: 1 }] }, kg(60));
}

function displayValues() {
  // @ts-expect-error: a load in the user's unit is not stored kg
  formatWeight(kgToDisplay(kg(100), "lb"), "lb");
  // @ts-expect-error: a distance in the user's unit is not stored km
  formatDistance(kmToDisplay(km(5), "lb"), "lb");
}

function otherUnit() {
  // @ts-expect-error: a distance is not a load
  formatWeight(km(5), "kg");
  // @ts-expect-error: a load is not a distance
  formatDistance(kg(100), "kg");
}

const set = { setType: "working", loadKg: null, rir: null, side: null } as const;
const slot = { sets: 3, rir: null, restSeconds: 90, loadKg: null } as const;

function distancesGoingIn() {
  const shown = kmToDisplay(km(5), "lb");
  setLogProblems({ ...set, measure: "km", amount: km(5) }, "distance");
  // @ts-expect-error: a distance Set Log's amount is Km, not a plain number
  setLogProblems({ ...set, measure: "km", amount: 5 }, "distance");
  // @ts-expect-error: nor one converted for display
  setLogProblems({ ...set, measure: "km", amount: shown }, "distance");
  setPrescriptionProblems({ ...slot, measure: "km", min: km(1), max: km(2) });
  // @ts-expect-error: the bottom of a distance range is Km
  setPrescriptionProblems({ ...slot, measure: "km", min: shown, max: km(2) });
  // @ts-expect-error: and so is the top
  setPrescriptionProblems({ ...slot, measure: "km", min: km(1), max: 2 });
  // @ts-expect-error: a Set Log Double Progression reads holds a Km distance too
  const performed: PerformedSet = { ...set, measure: "km", amount: 5 };
  // @ts-expect-error: and so does one a report reads
  const reported: ReportSetLog = { ...set, measure: "km", amount: shown };
  // @ts-expect-error: and a side of a comparison
  const compared: ComparedPerformance = { hardSets: 1, loadKg: null, volumeKg: null, measure: "km", amount: 5 };
  // Reps and seconds stay plain numbers.
  setLogProblems({ ...set, measure: "reps", amount: 5 }, "external");
  setPrescriptionProblems({ ...slot, measure: "seconds", min: 30, max: 60 });
  return [performed, reported, compared];
}

function distancesReadOut(
  log: SetLogInput,
  prescription: SetPrescription,
  reported: ReportSetLog,
  performed: PerformedSet,
  compared: ComparedPerformance,
  change: NonNullable<ExerciseComparison["amount"]>,
) {
  for (const prescribed of [
    prescription,
    defaultSetPrescription("Hypertrophy", "distance", "intermediate"),
    followLoadType(prescription, "external", "distance", "Hypertrophy", "intermediate"),
  ]) {
    // @ts-expect-error: a range is not a distance until its measure says so
    formatDistance(prescribed.min, "kg");
    if (prescribed.measure === "km") {
      formatDistance(prescribed.min, "kg");
      formatDistance(prescribed.max, "kg");
    }
  }
  for (const read of [log, reported, performed, compared]) {
    // @ts-expect-error: an amount is not a distance until its measure says so
    formatDistance(read.amount, "kg");
    if (read.measure === "km") formatDistance(read.amount, "kg");
  }
  if (change.measure === "km") {
    formatDistance(change.total, "kg");
    formatDistance(change.previous, "kg");
  }
}

describe("a stored load or distance", () => {
  it("is Kg or Km, from the units module", () => {
    expect(formatWeight(kg(100), "kg")).toBe("100");
    expect(formatWeight(displayToKg(225, "lb"), "lb")).toBe("225");
    expect(formatDistance(km(5), "kg")).toBe("5 km");
    expect(formatDistance(displayToKm(3, "lb"), "lb")).toBe("3 mi");
  });

  it.each([
    ["a plain number", plainNumbers],
    ["a value converted for display", displayValues],
    ["the other stored unit", otherUnit],
  ])("is never %s", (_, rejected) => {
    expect(rejected).toBeInstanceOf(Function);
  });

  it("stays Km beside its measure, in a Set Log, a Set Prescription and what a report totals", () => {
    expect(distancesGoingIn).toBeInstanceOf(Function);
    expect(distancesReadOut).toBeInstanceOf(Function);
  });
});
