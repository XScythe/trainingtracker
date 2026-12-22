// test-inputs: none
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { presetSettings, type GymProfilePresetId } from "../domain/gym-profile";
import { openTestDatabase } from "./testing";
import { createAppDataApi } from "./api";

/** The app after the onboarding steps that come before the Starter Program. */
function onboarded(preset: GymProfilePresetId = "commercial") {
  const api = createAppDataApi(openTestDatabase());
  api.setGoalProfile("Hypertrophy");
  api.setTrainingExperience("beginner");
  api.createGymProfile(presetSettings(preset));
  return api;
}

const slotsOf = (api: ReturnType<typeof onboarded>, programId: string) =>
  api.listWorkoutTemplates(programId).map((t) => ({
    name: t.name,
    slots: api
      .listExerciseSlots(t.id)
      .map((s) => ({ exerciseName: s.exerciseName, sets: s.sets, min: s.min, max: s.max, restSeconds: s.restSeconds })),
  }));

describe("the pending onboarding step", () => {
  it("is none for a database that never started onboarding, such as an older install's", () => {
    expect(onboarded().getPendingOnboardingStep()).toBeNull();
  });

  it.each(["weigh-in", "starter-program", null] as const)("is still %s after the database is opened again", (step) => {
    const directory = mkdtempSync(join(tmpdir(), "onboarding-"));
    const file = join(directory, "app.db");
    const api = createAppDataApi(openTestDatabase({ file }));
    api.setPendingOnboardingStep("weigh-in");
    api.setPendingOnboardingStep(step);

    expect(createAppDataApi(openTestDatabase({ file })).getPendingOnboardingStep()).toBe(step);
    rmSync(directory, { recursive: true });
  });
});

describe("accepting a Starter Program", () => {
  it("makes it the active Program, with Next Up its first Workout Template", () => {
    const api = onboarded();

    const program = api.createStarterProgram(4);

    expect(api.getActiveProgram()).toEqual(program);
    expect(program).toMatchObject({ name: "Starter Program", goalProfile: "Hypertrophy", active: true });
    expect(api.getNextUp()?.workoutTemplate?.name).toBe("Upper A");
  });

  it("saves the Workout Templates and Exercise Slots it suggested", () => {
    const api = onboarded();
    const suggested = api.suggestStarterProgram(2);

    const program = api.createStarterProgram(2);

    expect(slotsOf(api, program.id)).toEqual(
      suggested.workoutTemplates.map((t) => ({
        name: t.name,
        slots: t.slots.map(({ exerciseName, prescription: { sets, min, max, restSeconds } }) => ({
          exerciseName,
          sets,
          min,
          max,
          restSeconds,
        })),
      })),
    );
    // Beginner Hypertrophy: 6–15 reps, rest 1.5–3 min, 6 sets a week = 3 + 3.
    expect(slotsOf(api, program.id)[0].slots[0]).toEqual({
      exerciseName: "Barbell Squat",
      sets: 3,
      min: 6,
      max: 15,
      restSeconds: 135,
    });
  });

  it("becomes the active Program even beside another one", () => {
    const api = onboarded();
    api.createProgram({ name: "Mine", goalProfile: "Strength" });

    const program = api.createStarterProgram(3);

    expect(api.getActiveProgram()?.id).toBe(program.id);
    expect(api.listPrograms().map((p) => [p.name, p.active])).toEqual([
      ["Mine", false],
      ["Starter Program", true],
    ]);
  });
});

describe("suggesting a Starter Program", () => {
  it("saves nothing", () => {
    const api = onboarded();
    api.suggestStarterProgram(5);
    expect(api.listPrograms()).toEqual([]);
    expect(api.getNextUp()).toBeNull();
  });

  it("is built from the active Gym Profile and never offers an Excluded Exercise", () => {
    const api = onboarded("bodyweight");
    api.excludeExercise("Pushups");

    const names = api.suggestStarterProgram(2).workoutTemplates.flatMap((t) => t.slots.map((s) => s.exerciseName));

    expect(names).toContain("Push-Up Wide");
    expect(names).not.toContain("Pushups");
    expect(names).not.toContain("Barbell Squat");
  });

  it("needs a Goal Profile, a Training Experience and a Gym Profile", () => {
    const api = createAppDataApi(openTestDatabase());
    expect(() => api.suggestStarterProgram(3)).toThrow("Goal Profile");
    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("beginner");
    expect(() => api.createStarterProgram(3)).toThrow("Gym Profile");
    expect(api.listPrograms()).toEqual([]);
  });
});
