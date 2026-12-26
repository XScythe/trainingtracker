import { describe, expect, it } from "vitest";
import { activeTargets, TRAINING_EXPERIENCES } from "../domain/goal-profile-targets";
import type { LoadType } from "../domain/exercise-enrichment";
import { presetSettings } from "../domain/gym-profile";
import { GOAL_PROFILES } from "../domain/program";
import { createAppDataApi, type BundledExercise } from "./api";
import { migrateToLatest, openTestDatabase, seedAtOldVersion, setWeightUnitAtOldVersion } from "./testing";

const bundled = (id: string, loadType: LoadType = "external"): BundledExercise => ({
  id,
  name: id,
  equipment: "dumbbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: ["Press it."],
  movementPattern: "horizontal push",
  equipmentCategories: ["dumbbell"],
  loadType,
  unilateral: false,
  cues: ["Brace"],
});

const library = () => [bundled("Bench Press"), bundled("Row"), bundled("Plank", "time")];

const setup = () => {
  const db = openTestDatabase();
  const api = createAppDataApi(db, library());
  const program = api.createProgram({ name: "Heavy", goalProfile: "Strength" });
  const template = api.addWorkoutTemplate(program.id, "A");
  return { db, api, template };
};

describe("Goal Profile and Training Experience settings", () => {
  it("are not chosen on a new database, so there are no active targets", () => {
    const api = createAppDataApi(openTestDatabase());
    expect(api.getGoalProfile()).toBeNull();
    expect(api.getTrainingExperience()).toBeNull();
    expect(api.getActiveTargets()).toBeNull();
    api.setGoalProfile("Hypertrophy");
    expect(api.getActiveTargets()).toBeNull();
  });

  it("are stored, replaced and kept when the database is reopened, without losing the other settings", () => {
    const db = openTestDatabase();
    const api = createAppDataApi(db);
    api.setWeightUnit("lb");
    api.setDefaultRestSeconds(45);
    api.setGoalProfile("Fat Loss");
    api.setTrainingExperience("beginner");
    api.setGoalProfile("Strength");
    api.setTrainingExperience("advanced");
    const reopened = createAppDataApi(db);
    expect(reopened.getGoalProfile()).toBe("Strength");
    expect(reopened.getTrainingExperience()).toBe("advanced");
    expect(reopened.getWeightUnit()).toBe("lb");
    expect(reopened.getDefaultRestSeconds()).toBe(45);
  });

  it("reject what is not a Goal Profile or a Training Experience", () => {
    const api = createAppDataApi(openTestDatabase());
    expect(() => api.setGoalProfile("Bulking" as never)).toThrow(RangeError);
    expect(() => api.setTrainingExperience("expert" as never)).toThrow(RangeError);
    expect(api.getGoalProfile()).toBeNull();
    expect(api.getTrainingExperience()).toBeNull();
  });

  it("give the active targets of whatever is chosen now", () => {
    const api = createAppDataApi(openTestDatabase());
    for (const goal of GOAL_PROFILES) {
      for (const experience of TRAINING_EXPERIENCES) {
        api.setGoalProfile(goal);
        api.setTrainingExperience(experience);
        expect(api.getActiveTargets()).toEqual(activeTargets(goal, experience));
      }
    }
  });

  it("are added by a migration that keeps a populated database", () => {
    const db = openTestDatabase({ version: 9 });
    const before = createAppDataApi(db, library());
    setWeightUnitAtOldVersion(db, "lb");
    before.createGymProfile(presetSettings("home-dumbbells"));
    const program = seedAtOldVersion(db, () => before.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" }));
    migrateToLatest(db);
    const api = createAppDataApi(db, library());
    expect(api.getWeightUnit()).toBe("lb");
    expect(api.listPrograms()).toEqual([program]);
    expect(api.getGoalProfile()).toBeNull();
    expect(api.getTrainingExperience()).toBeNull();
  });
});

describe("Training Experience and new Set Prescriptions", () => {
  // Strength reps 6-10 / 3-8 / 1-6; rest 2-3 / 3-5 / 3-5 min, midpoints 150 and 240 s.
  it.each([
    ["beginner", { min: 6, max: 10, restSeconds: 150 }],
    ["intermediate", { min: 3, max: 8, restSeconds: 240 }],
    ["advanced", { min: 1, max: 6, restSeconds: 240 }],
  ] as const)("starts a %s's Exercise Slot from the Program's Goal Profile at that level", (experience, expected) => {
    const { api, template } = setup();
    api.setTrainingExperience(experience);
    expect(api.addExerciseSlot(template.id, "Bench Press")).toMatchObject(expected);
  });

  it("uses the intermediate targets while no Training Experience is chosen", () => {
    const { api, template } = setup();
    expect(api.addExerciseSlot(template.id, "Bench Press")).toMatchObject({ min: 3, max: 8, restSeconds: 240 });
  });

  it("reads the Program's Goal Profile, not the one chosen in settings", () => {
    const { api, template } = setup();
    api.setGoalProfile("Muscular Endurance");
    api.setTrainingExperience("advanced");
    expect(api.addExerciseSlot(template.id, "Bench Press")).toMatchObject({ min: 1, max: 6 });
  });

  it("applies a change at once to the next Exercise Slot and leaves saved ones alone", () => {
    const { api, template } = setup();
    api.setTrainingExperience("beginner");
    api.addExerciseSlot(template.id, "Bench Press");
    api.setTrainingExperience("advanced");
    api.addExerciseSlot(template.id, "Row");
    expect(api.listExerciseSlots(template.id).map(({ min, max }) => [min, max])).toEqual([
      [6, 10],
      [1, 6],
    ]);
  });

  it("applies a change at once to the reps a mid-Session swap starts again, keeping the rest", () => {
    const { api, template } = setup();
    api.setTrainingExperience("beginner");
    api.createGymProfile(presetSettings("commercial"));
    api.addExerciseSlot(template.id, "Plank");
    const session = api.startSession({ workoutTemplateId: template.id });
    api.setTrainingExperience("advanced");
    // A time target becomes reps, which start again from the Goal Profile: advanced Strength, 1-6.
    const swapped = api.swapSessionExercise(session.exercises[0].id, "Bench Press");
    expect(swapped.prescription).toMatchObject({ measure: "reps", min: 1, max: 6, restSeconds: 150 });
  });
});
