import { describe, expect, it } from "vitest";
import { measured } from "../domain/set-prescription";
import { LOAD_TYPES, type LoadType } from "../domain/exercise-enrichment";
import type { ExerciseMetadata } from "../domain/exercise-metadata";
import { presetSettings } from "../domain/gym-profile";
import type { GoalProfile } from "../domain/program";
import { createAppDataApi, type BundledExercise, type ExerciseSlot } from "./api";
import { migrateToLatest, openTestDatabase, seedAtOldVersion, setWeightUnitAtOldVersion } from "./testing";
import { kg, km } from "../domain/units";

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
    api.updateSetPrescription(slot.id, { sets: 4, measure: "reps", min: 8, max: 12, rir: 2, restSeconds: 90, loadKg: kg(61.235) });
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
    expect(() =>
      api.updateSetPrescription(slot.id, { sets: 3, measure: "reps", min: 12, max: 8, rir: null, restSeconds: 90, loadKg: null }),
    ).toThrow(/min reps must not exceed max reps/);
    expect(() =>
      api.updateSetPrescription(slot.id, { sets: 3, measure: "reps", min: 8, max: 12, rir: 6, restSeconds: 90, loadKg: null }),
    ).toThrow(RangeError);
    expect(() =>
      api.updateSetPrescription("nope", { sets: 3, measure: "reps", min: 8, max: 12, rir: null, restSeconds: 90, loadKg: null }),
    ).toThrow(RangeError);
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
    api.updateSetPrescription(a.id, { sets: 5, measure: "reps", min: 5, max: 5, rir: 1, restSeconds: 180, loadKg: kg(80) });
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
    api.updateSetPrescription(a.id, { sets: 4, measure: "reps", min: 8, max: 10, rir: 2, restSeconds: 120, loadKg: kg(50) });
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
    const { api, program, template } = setup();
    api.addExerciseSlot(template.id, "Bench Press");
    const lower = api.addWorkoutTemplate(program.id, "Lower A");
    api.addExerciseSlot(lower.id, "Row");
    api.deleteWorkoutTemplate(template.id);
    expect(api.listExerciseSlots(template.id)).toEqual([]);
    expect(exercisesOf(api.listExerciseSlots(lower.id))).toEqual(["Row"]);
    api.deleteProgram(program.id);
    expect(api.listExerciseSlots(lower.id)).toEqual([]);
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

const metadataOf = (api: ReturnType<typeof setup>["api"], id: string): ExerciseMetadata => {
  const { name, movementPattern, primaryMuscles, secondaryMuscles, equipment, requiredEquipment, loadType, unilateral, notes } =
    api.getExercise(id)!;
  return { name, movementPattern, primaryMuscles, secondaryMuscles, equipment, requiredEquipment, loadType, unilateral, notes };
};

/**
 * The three ways an Exercise's Load Type changes under its Exercise Slots. Each returns the api, a
 * Workout Template, the Exercise's id with Load Type `from`, and a function that changes it to `to`.
 */
const loadTypeChanges = {
  "editing a Custom Exercise": (from: LoadType, to: LoadType) => {
    const { api, template } = setup("Strength");
    const exercise = api.createCustomExercise({ ...metadataOf(api, "Bench Press"), name: "Sled", loadType: from, photoUri: null });
    return {
      api,
      template,
      exerciseId: exercise.id,
      change: () => api.updateExercise(exercise.id, { ...metadataOf(api, exercise.id), loadType: to }),
    };
  },
  "editing a bundled Exercise": (from: LoadType, to: LoadType) => {
    const db = openTestDatabase();
    const api = createAppDataApi(db, [bundled("Sled", from)]);
    const template = api.addWorkoutTemplate(api.createProgram({ name: "P", goalProfile: "Strength" }).id, "A");
    return { api, template, exerciseId: "Sled", change: () => api.updateExercise("Sled", { ...metadataOf(api, "Sled"), loadType: to }) };
  },
  "resetting a bundled Exercise": (from: LoadType, to: LoadType) => {
    const db = openTestDatabase();
    const api = createAppDataApi(db, [bundled("Sled", to)]);
    api.updateExercise("Sled", { ...metadataOf(api, "Sled"), loadType: from });
    const template = api.addWorkoutTemplate(api.createProgram({ name: "P", goalProfile: "Strength" }).id, "A");
    return { api, template, exerciseId: "Sled", change: () => api.resetExercise("Sled") };
  },
};
const transitions = LOAD_TYPES.flatMap((from) => LOAD_TYPES.filter((to) => to !== from).map((to) => [from, to] as const));
const measureOf = (loadType: LoadType) => (loadType === "time" ? "seconds" : loadType === "distance" ? "km" : "reps");
/** Strength, intermediate defaults per measure: 3-8 reps, 30-60 s, 1-2 km. */
const strengthRange = { reps: [3, 8], seconds: [30, 60], km: [1, 2] } as const;

describe.each(Object.entries(loadTypeChanges))("Exercise Slots after %s changes its Load Type", (_path, arrange) => {
  /** Adds a slot for the Exercise at `from` and edits every target away from its default. */
  const slotAt = (from: LoadType, to: LoadType) => {
    const arranged = arrange(from, to);
    const slot = arranged.api.addExerciseSlot(arranged.template.id, arranged.exerciseId);
    const isReps = measureOf(from) === "reps";
    const range = measured(measureOf(from), { min: isReps ? 10 : 20, max: isReps ? 12 : 25 });
    const saved = { sets: 5, ...range, rir: 1, restSeconds: 200, loadKg: isReps ? kg(42.5) : null };
    arranged.api.updateSetPrescription(slot.id, saved);
    return { ...arranged, slot, saved };
  };

  it.each(transitions)("%s to %s: shows the new measure and never the old load or a range in the old unit", (from, to) => {
    const { api, template, change, saved } = slotAt(from, to);
    change();
    const sameMeasure = measureOf(from) === measureOf(to);
    const [min, max] = sameMeasure ? [saved.min, saved.max] : strengthRange[measureOf(to)];
    expect(api.listExerciseSlots(template.id)).toEqual([
      expect.objectContaining({
        loadType: to,
        prescribedFor: from,
        measure: measureOf(to),
        min,
        max,
        loadKg: null,
        sets: 5,
        rir: 1,
        restSeconds: 200,
      }),
    ]);
  });

  it.each(transitions)("%s to %s: saving writes the Set Prescription for the new Load Type", (from, to) => {
    const { api, template, slot, change } = slotAt(from, to);
    change();
    const [followed] = api.listExerciseSlots(template.id);
    const loadKg = measureOf(to) === "reps" ? kg(7.5) : null;
    api.updateSetPrescription(slot.id, { ...followed, loadKg });
    expect(api.listExerciseSlots(template.id)[0]).toMatchObject({ prescribedFor: to, measure: measureOf(to), loadKg });
  });

  it.each(transitions)("%s to %s and back before saving: the saved targets return unchanged", (from, to) => {
    const { api, template, change, saved, exerciseId } = slotAt(from, to);
    change();
    api.updateExercise(exerciseId, { ...metadataOf(api, exerciseId), loadType: from });
    expect(api.listExerciseSlots(template.id)[0]).toMatchObject({
      ...saved,
      loadType: from,
      prescribedFor: from,
      measure: measureOf(from),
    });
  });
});

describe("Exercise Slots following a Load Type change, beyond one edit", () => {
  const withSled = (loadType: LoadType, goalProfile: GoalProfile = "Strength") => {
    const db = openTestDatabase();
    const api = createAppDataApi(db, [bundled("Sled", loadType)]);
    const template = api.addWorkoutTemplate(api.createProgram({ name: "P", goalProfile }).id, "A");
    const slot = api.addExerciseSlot(template.id, "Sled");
    const changeTo = (to: LoadType) => api.updateExercise("Sled", { ...metadataOf(api, "Sled"), loadType: to });
    return { db, api, template, slot, changeTo };
  };
  const saved = { sets: 5, measure: "reps" as const, min: 10, max: 12, rir: 1, restSeconds: 200, loadKg: kg(42.5) };

  it("start a range in a new measure from the Program's own Goal Profile", () => {
    const { api, template, slot, changeTo } = withSled("time", "Muscular Endurance");
    api.updateSetPrescription(slot.id, { ...saved, measure: "seconds", min: 20, max: 40, loadKg: null });
    changeTo("external");
    // Muscular Endurance, intermediate: 15-25 reps.
    expect(api.listExerciseSlots(template.id)[0]).toMatchObject({ measure: "reps", min: 15, max: 25 });
  });

  it("judge two changes before a save against the Load Type the targets were saved for", () => {
    const { api, template, slot, changeTo } = withSled("external");
    api.updateSetPrescription(slot.id, saved);
    changeTo("time");
    changeTo("bodyweight");
    // Reps still count reps, so the range stays; an added load is not a target load, so it goes.
    expect(api.listExerciseSlots(template.id)[0]).toMatchObject({
      prescribedFor: "external",
      measure: "reps",
      min: 10,
      max: 12,
      loadKg: null,
    });
  });

  it("carry into copies made by duplicating the slot or its Workout Template", () => {
    const { api, template, slot, changeTo } = withSled("external");
    api.updateSetPrescription(slot.id, saved);
    changeTo("distance");
    const slotCopy = api.duplicateExerciseSlot(slot.id);
    const templateCopy = api.duplicateWorkoutTemplate(template.id);
    const followed = { loadType: "distance", prescribedFor: "external", measure: "km", min: 1, max: 2, loadKg: null };
    expect(slotCopy).toMatchObject(followed);
    expect(api.listExerciseSlots(templateCopy.id)).toEqual([expect.objectContaining(followed), expect.objectContaining(followed)]);
    // Saving the original rewrites only the original.
    api.updateSetPrescription(slot.id, { ...saved, measure: "km", min: km(3), max: km(5), loadKg: null });
    expect(api.listExerciseSlots(template.id).map((s) => s.prescribedFor)).toEqual(["distance", "external"]);
  });

  it("keep the saved targets when the Exercise is gone from the library, and save them in their own measure", () => {
    const { db, api, slot, template } = withSled("bodyweight");
    api.updateSetPrescription(slot.id, saved);
    const without = createAppDataApi(db, []);
    expect(without.listExerciseSlots(template.id)[0]).toMatchObject({
      exerciseName: null,
      loadType: null,
      prescribedFor: "bodyweight",
      ...saved,
      measure: "reps",
    });
    without.updateSetPrescription(slot.id, { ...saved, max: 15 });
    expect(without.listExerciseSlots(template.id)[0]).toMatchObject({ prescribedFor: "bodyweight", max: 15, loadKg: 42.5 });
  });
});

describe("migration to Exercise Slots", () => {
  it("keeps a populated database's Programs and Workout Templates", () => {
    const db = openTestDatabase({ version: 4 });
    const before = createAppDataApi(db, library());
    setWeightUnitAtOldVersion(db, "lb");
    before.createGymProfile(presetSettings("home-dumbbells"));
    const program = seedAtOldVersion(db, () => before.createProgram({ name: "Upper Lower", goalProfile: "General Fitness" }));
    const upper = seedAtOldVersion(db, () => before.addWorkoutTemplate(program.id, "Upper A"));
    migrateToLatest(db);
    const api = createAppDataApi(db, library());
    expect(api.getWeightUnit()).toBe("lb");
    expect(api.listWorkoutTemplates(program.id)).toEqual([upper]);
    // General Fitness, intermediate: 8-15 reps; rest 1.5-3 min, midpoint 2.25 min.
    expect(api.addExerciseSlot(upper.id, "Row")).toMatchObject({ min: 8, max: 15, restSeconds: 135 });
  });
});
