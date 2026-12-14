import { describe, expect, it } from "vitest";
import { presetSettings } from "../domain/gym-profile";
import type { AppDataApi } from "./api";

// The `@ts-expect-error` lines are the test: `bun run typecheck` fails on any of them that stops being a type error. Nothing
// here runs against a database.
function plainNumbers(api: AppDataApi) {
  // @ts-expect-error: a Set Log's load is Kg
  api.recordSetLog("exercise", { setType: "working", amount: 5, loadKg: 100, rir: null });
  // @ts-expect-error: an edited Set Log's load is Kg
  api.updateSetLog("log", { setType: "working", amount: 5, loadKg: 100, rir: null });
  // @ts-expect-error: a Cardio Log's distance is Km
  api.addCardioLog("session", { exerciseId: "rowing", durationSeconds: 60, distanceKm: 5, intensity: "easy" });
  // @ts-expect-error: a Weigh-in is Kg
  api.addWeighIn({ weightKg: 80, recordedAt: 0 });
  // @ts-expect-error: a Gym Profile's increments are Kg
  api.createGymProfile({ ...presetSettings("blank"), dumbbellIncrementKg: 2.5 });
  // @ts-expect-error: a Set Prescription's load is Kg
  api.updateSetPrescription("slot", { sets: 3, min: 5, max: 8, rir: null, restSeconds: 90, loadKg: 60 });
}

describe("the app data API", () => {
  it("takes stored loads and distances only as Kg and Km", () => {
    expect(plainNumbers).toBeInstanceOf(Function);
  });
});
