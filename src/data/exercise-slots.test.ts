import { describe, expect, it } from "vitest";
import type { LoadType } from "../domain/exercise-enrichment";
import { presetSettings } from "../domain/gym-profile";
import type { GoalProfile } from "../domain/program";
import { createAppDataApi, type BundledExercise, type ExerciseSlot } from "./api";
import * as schema from "./schema";
import { migrateToLatest, openTestDatabase } from "./testing";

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

const library = () => [
  bundled("Bench Press"),
  bundled("Fly"),
  bundled("Row"),
  bundled("Plank", "time"),
  bundled("Rowing Stationary", "distance"),
  bundled("Dip", "bodyweight"),
];

const setup = (goalProfile: GoalProfile = "Hypertrophy") => {
  const db = openTestDatabase();
  const api = createAppDataApi(db, library());
  const program = api.createProgram({ name: "Upper Lower", goalProfile });
  const template = api.addWorkoutTemplate(program.id, "Upper A");
  return { db, api, program, template };
};
const exercisesOf = (slots: ExerciseSlot[]) => slots.map((s) => s.exerciseId);
/** Everything an Exercise Slot holds but its identity and template. */
const content = ({ id: _id, workoutTemplateId: _t, ...rest }: ExerciseSlot) => rest;

describe("Exercise Slots", () => {
  it("adds Exercise Slots in order with the Goal Profile's rep range and rest", () => {
    const { api, template } = setup("Strength");
    const bench = api.addExerciseSlot(template.id, "Bench Press");
    api.addExerciseSlot(template.id, "Row");
    // Strength, intermediate: 3-8 reps; rest 3-5 min, midpoint 4 min.
    expect(bench).toMatchObject({
      workoutTemplateId: template.id,
      exerciseId: "Bench Press",
      exerciseName: "Bench Press",
      loadType: "external",
      sets: 3,
      measure: "reps",
      min: 3,
      max: 8,
      rir: null,
      restSeconds: 240,
      loadKg: null,
    });
    expect(exercisesOf(api.listExerciseSlots(template.id))).toEqual(["Bench Press", "Row"]);
  });

  it("prescribes seconds for a time-held Exercise and km for a distance Exercise", () => {
    const { api, template } = setup();
    expect(api.addExerciseSlot(template.id, "Plank")).toMatchObject({ measure: "seconds", min: 30, max: 60, restSeconds: 150 });
    expect(api.addExerciseSlot(template.id, "Rowing Stationary")).toMatchObject({ measure: "km", min: 1, max: 2 });
  });

  it("refuses an unknown Workout Template, an unknown Exercise and an Excluded Exercise", () => {
    const { api, template } = setup();
    api.excludeExercise("Fly");
    expect(() => api.addExerciseSlot("nope", "Row")).toThrow(RangeError);
    expect(() => api.addExerciseSlot(template.id, "nope")).toThrow(RangeError);
    expect(() => api.addExerciseSlot(template.id, "Fly")).toThrow(RangeError);
    expect(api.listExerciseSlots(template.id)).toEqual([]);
  });

  it("edits a Set Prescription, storing the load in kg", () => {
    const { api, template } = setup();
    const slot = api.addExerciseSlot(template.id, "Bench Press");
    api.updateSetPrescription(slot.id, { sets: 4, min: 8, max: 12, rir: 2, restSeconds: 90, loadKg: 61.235 });
    expect(api.listExerciseSlots(template.id)[0]).toMatchObject({
      sets: 4,
      measure: "reps",
      min: 8,
      max: 12,
      rir: 2,
      restSeconds: 90,
      loadKg: 61.235,
    });
  });

  it("refuses a minimum above the maximum and keeps the stored prescription", () => {
    const { api, template } = setup();
    const slot = api.addExerciseSlot(template.id, "Bench Press");
    expect(() => api.updateSetPrescription(slot.id, { sets: 3, min: 12, max: 8, rir: null, restSeconds: 90, loadKg: null })).toThrow(
      /min reps must not exceed max reps/,
    );
    expect(() => api.updateSetPrescription(slot.id, { sets: 3, min: 8, max: 12, rir: 6, restSeconds: 90, loadKg: null })).toThrow(
      RangeError,
    );
    expect(() => api.updateSetPrescription("nope", { sets: 3, min: 8, max: 12, rir: null, restSeconds: 90, loadKg: null })).toThrow(
      RangeError,
    );
    expect(api.listExerciseSlots(template.id)[0]).toMatchObject({ min: 6, max: 15 });
  });

  it("reorders Exercise Slots and keeps adding after the last", () => {
    const { api, template } = setup();
    const [a, b, c] = ["Bench Press", "Fly", "Row"].map((e) => api.addExerciseSlot(template.id, e));
    api.reorderExerciseSlots(template.id, [c.id, a.id, b.id]);
    expect(exercisesOf(api.listExerciseSlots(template.id))).toEqual(["Row", "Bench Press", "Fly"]);
    api.addExerciseSlot(template.id, "Plank");
    expect(exercisesOf(api.listExerciseSlots(template.id))).toEqual(["Row", "Bench Press", "Fly", "Plank"]);
  });

  it("refuses an order that is not exactly the Workout Template's Exercise Slots", () => {
    const { api, program, template } = setup();
    const a = api.addExerciseSlot(template.id, "Bench Press");
    const b = api.addExerciseSlot(template.id, "Row");
    const other = api.addExerciseSlot(api.addWorkoutTemplate(program.id, "Lower A").id, "Fly");
    expect(() => api.reorderExerciseSlots(template.id, [b.id])).toThrow(RangeError);
    expect(() => api.reorderExerciseSlots(template.id, [b.id, b.id])).toThrow(RangeError);
    expect(() => api.reorderExerciseSlots(template.id, [b.id, other.id])).toThrow(RangeError);
    expect(api.listExerciseSlots(template.id).map((s) => s.id)).toEqual([a.id, b.id]);
  });

  it("duplicates an Exercise Slot right after the original with its Set Prescription", () => {
    const { api, template } = setup();
    const a = api.addExerciseSlot(template.id, "Bench Press");
    api.addExerciseSlot(template.id, "Row");
    api.updateSetPrescription(a.id, { sets: 5, min: 5, max: 5, rir: 1, restSeconds: 180, loadKg: 80 });
    const copy = api.duplicateExerciseSlot(a.id);
    const slots = api.listExerciseSlots(template.id);
    expect(slots.map((s) => s.id)).toEqual([a.id, copy.id, slots[2].id]);
    expect(copy.id).not.toBe(a.id);
    expect(content(copy)).toEqual(content(slots[0]));
    expect(copy).toMatchObject({ sets: 5, min: 5, max: 5, rir: 1, restSeconds: 180, loadKg: 80 });
    expect(() => api.duplicateExerciseSlot("nope")).toThrow(RangeError);
  });

  it("deletes an Exercise Slot", () => {
    const { api, template } = setup();
    const a = api.addExerciseSlot(template.id, "Bench Press");
    api.addExerciseSlot(template.id, "Row");
    api.deleteExerciseSlot(a.id);
    expect(exercisesOf(api.listExerciseSlots(template.id))).toEqual(["Row"]);
    expect(() => api.deleteExerciseSlot(a.id)).toThrow(RangeError);
  });

  it("finds a Workout Template by id", () => {
    const { api, template } = setup();
    expect(api.getWorkoutTemplate(template.id)).toEqual(template);
    expect(api.getWorkoutTemplate("nope")).toBeNull();
  });
});

describe("Exercise Slots and Workout Templates", () => {
  it("are copied when their Workout Template is duplicated", () => {
    const { api, template } = setup();
    const a = api.addExerciseSlot(template.id, "Bench Press");
    api.addExerciseSlot(template.id, "Plank");
    api.updateSetPrescription(a.id, { sets: 4, min: 8, max: 10, rir: 2, restSeconds: 120, loadKg: 50 });
    const copy = api.duplicateWorkoutTemplate(template.id);
    const original = api.listExerciseSlots(template.id);
    const copied = api.listExerciseSlots(copy.id);
    expect(copied.map(content)).toEqual(original.map(content));
    expect(copied.every((s) => s.workoutTemplateId === copy.id)).toBe(true);
    expect(new Set([...original, ...copied].map((s) => s.id)).size).toBe(4);
    // Editing the copy leaves the original alone.
    api.deleteExerciseSlot(copied[0].id);
    expect(exercisesOf(api.listExerciseSlots(template.id))).toEqual(["Bench Press", "Plank"]);
  });

  it("are deleted with their Workout Template and with their Program", () => {
    const { db, api, program, template } = setup();
    api.addExerciseSlot(template.id, "Bench Press");
    const lower = api.addWorkoutTemplate(program.id, "Lower A");
    api.addExerciseSlot(lower.id, "Row");
    api.deleteWorkoutTemplate(template.id);
    expect(
      db
        .select()
        .from(schema.exerciseSlots)
        .all()
        .map((r) => r.exerciseId),
    ).toEqual(["Row"]);
    api.deleteProgram(program.id);
    expect(db.select().from(schema.exerciseSlots).all()).toEqual([]);
  });

  it("show the Exercise's current name", () => {
    const db = openTestDatabase();
    const api = createAppDataApi(db, library());
    const template = api.addWorkoutTemplate(api.createProgram({ name: "A", goalProfile: "Fat Loss" }).id, "Full Body");
    const custom = api.createCustomExercise({
      name: "Sled Push",
      movementPattern: "carry",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: [],
      equipment: null,
      requiredEquipment: [],
      loadType: "external",
      unilateral: false,
      notes: "",
      photoUri: null,
    });
    api.addExerciseSlot(template.id, custom.id);
    api.updateExercise(custom.id, { ...custom, name: "Prowler Push" });
    expect(api.listExerciseSlots(template.id)[0].exerciseName).toBe("Prowler Push");
  });
});

describe("migration to Exercise Slots", () => {
  it("keeps a populated database's Programs and Workout Templates", () => {
    const db = openTestDatabase({ version: 4 });
    const before = createAppDataApi(db, library());
    before.setWeightUnit("lb");
    before.createGymProfile(presetSettings("home-dumbbells"));
    const program = before.createProgram({ name: "Upper Lower", goalProfile: "General Fitness" });
    const upper = before.addWorkoutTemplate(program.id, "Upper A");
    migrateToLatest(db);
    const api = createAppDataApi(db, library());
    expect(api.getWeightUnit()).toBe("lb");
    expect(api.listWorkoutTemplates(program.id)).toEqual([upper]);
    // General Fitness, intermediate: 8-15 reps; rest 1.5-3 min, midpoint 2.25 min.
    expect(api.addExerciseSlot(upper.id, "Row")).toMatchObject({ min: 8, max: 15, restSeconds: 135 });
  });
});
