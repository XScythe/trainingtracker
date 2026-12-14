import { describe, expect, it } from "vitest";
import { estimatedOneRepMaxKg } from "./estimated-one-rep-max";
import { nextLoadAbove, presetSettings } from "./gym-profile";
import { plateCalculator } from "./plates";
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
});
