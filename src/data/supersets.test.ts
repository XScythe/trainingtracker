import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { slotBlocks } from "../domain/superset";
import { createAppDataApi, type BundledExercise, type ExerciseSlot } from "./api";
import { migrateToLatest, openTestDatabase, seedAtOldVersion } from "./testing";

const bundled = (id: string): BundledExercise => ({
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
  loadType: "external",
  unilateral: false,
  cues: ["Brace"],
});

const EXERCISES = ["Bench Press", "Fly", "Row", "Curl", "Pushdown"];

/** A Workout Template holding one Exercise Slot per Exercise, in order. */
const setup = (exercises: string[] = EXERCISES) => {
  const db = openTestDatabase();
  const api = createAppDataApi(db, EXERCISES.map(bundled));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const template = api.addWorkoutTemplate(program.id, "Upper A");
  const slots = exercises.map((e) => api.addExerciseSlot(template.id, e));
  const list = () => api.listExerciseSlots(template.id);
  return { api, program, template, slots, list };
};

/** The Workout Template as blocks of Exercise names: one array per single slot or Superset. */
const blocksOf = (slots: ExerciseSlot[]) =>
  slotBlocks(slots).map((b) => (b.kind === "slot" ? [b.slot.exerciseId] : b.slots.map((s) => s.exerciseId)));

describe("Supersets", () => {
  it("lists every new Exercise Slot as a single slot", () => {
    const { list } = setup();
    expect(list().map((s) => s.supersetId)).toEqual([null, null, null, null, null]);
  });

  it("groups two or more adjacent Exercise Slots into a Superset", () => {
    const { api, template, slots, list } = setup();
    const [, fly, row, curl] = slots;
    const supersetId = api.groupSuperset(template.id, [fly.id, row.id, curl.id]);
    expect(blocksOf(list())).toEqual([["Bench Press"], ["Fly", "Row", "Curl"], ["Pushdown"]]);
    expect(list().map((s) => s.supersetId)).toEqual([null, supersetId, supersetId, supersetId, null]);
  });

  it("refuses one slot, slots that are not adjacent, and slots of another Workout Template", () => {
    const { api, program, template, slots, list } = setup();
    const [bench, , row] = slots;
    const other = api.addWorkoutTemplate(program.id, "Lower A");
    const squat = api.addExerciseSlot(other.id, "Row");
    expect(() => api.groupSuperset(template.id, [bench.id])).toThrow(RangeError);
    expect(() => api.groupSuperset(template.id, [bench.id, row.id])).toThrow(RangeError);
    expect(() => api.groupSuperset(template.id, [row.id, squat.id])).toThrow(RangeError);
    expect(() => api.groupSuperset("nope", [bench.id, row.id])).toThrow(RangeError);
    expect(list().every((s) => s.supersetId === null)).toBe(true);
  });

  it("ungroups a Superset back into single slots", () => {
    const { api, template, slots, list } = setup();
    const [bench, fly, row, curl] = slots;
    const kept = api.groupSuperset(template.id, [bench.id, fly.id]);
    const ungrouped = api.groupSuperset(template.id, [row.id, curl.id]);
    api.ungroupSuperset(template.id, ungrouped);
    expect(blocksOf(list())).toEqual([["Bench Press", "Fly"], ["Row"], ["Curl"], ["Pushdown"]]);
    expect(list()[0].supersetId).toBe(kept);
    expect(() => api.ungroupSuperset(template.id, "nope")).toThrow(RangeError);
  });

  it("dissolves a two-slot Superset when one of its slots is deleted", () => {
    const { api, template, slots, list } = setup();
    const [bench, fly] = slots;
    api.groupSuperset(template.id, [bench.id, fly.id]);
    api.deleteExerciseSlot(fly.id);
    expect(list().map((s) => s.supersetId)).toEqual([null, null, null, null]);
    expect(blocksOf(list())).toEqual([["Bench Press"], ["Row"], ["Curl"], ["Pushdown"]]);
  });

  it("keeps a Superset of three when one of its slots is deleted", () => {
    const { api, template, slots, list } = setup();
    const [bench, fly, row] = slots;
    api.groupSuperset(template.id, [bench.id, fly.id, row.id]);
    api.deleteExerciseSlot(fly.id);
    expect(blocksOf(list())).toEqual([["Bench Press", "Row"], ["Curl"], ["Pushdown"]]);
  });

  it("adds a duplicated slot of a Superset to that Superset, right after the original", () => {
    const { api, template, slots, list } = setup();
    const [bench, fly] = slots;
    api.groupSuperset(template.id, [bench.id, fly.id]);
    api.duplicateExerciseSlot(fly.id);
    expect(blocksOf(list())).toEqual([["Bench Press", "Fly", "Fly"], ["Row"], ["Curl"], ["Pushdown"]]);
  });

  it("keeps its Supersets when a Workout Template is duplicated, as Supersets of the copy alone", () => {
    const { api, template, slots, list } = setup();
    const [bench, fly, row, curl] = slots;
    api.groupSuperset(template.id, [bench.id, fly.id]);
    api.groupSuperset(template.id, [row.id, curl.id]);
    const copy = api.duplicateWorkoutTemplate(template.id);
    const copied = api.listExerciseSlots(copy.id);
    expect(blocksOf(copied)).toEqual([["Bench Press", "Fly"], ["Row", "Curl"], ["Pushdown"]]);
    // Ungrouping in the copy leaves the original's Supersets alone.
    api.ungroupSuperset(copy.id, copied[0].supersetId!);
    expect(blocksOf(api.listExerciseSlots(copy.id))).toEqual([["Bench Press"], ["Fly"], ["Row", "Curl"], ["Pushdown"]]);
    expect(blocksOf(list())).toEqual([["Bench Press", "Fly"], ["Row", "Curl"], ["Pushdown"]]);
  });

  it("reorders a Superset as a block and within it", () => {
    const { api, template, slots, list } = setup();
    const [bench, fly, row, curl, pushdown] = slots;
    api.groupSuperset(template.id, [fly.id, row.id]);
    api.reorderExerciseSlots(template.id, [fly.id, row.id, bench.id, curl.id, pushdown.id]);
    expect(blocksOf(list())).toEqual([["Fly", "Row"], ["Bench Press"], ["Curl"], ["Pushdown"]]);
    api.reorderExerciseSlots(template.id, [row.id, fly.id, bench.id, curl.id, pushdown.id]);
    expect(blocksOf(list())).toEqual([["Row", "Fly"], ["Bench Press"], ["Curl"], ["Pushdown"]]);
  });

  it("refuses an order that puts another slot inside a Superset", () => {
    const { api, template, slots, list } = setup();
    const [bench, fly, row, curl, pushdown] = slots;
    api.groupSuperset(template.id, [fly.id, row.id]);
    expect(() => api.reorderExerciseSlots(template.id, [fly.id, bench.id, row.id, curl.id, pushdown.id])).toThrow(RangeError);
    expect(blocksOf(list())).toEqual([["Bench Press"], ["Fly", "Row"], ["Curl"], ["Pushdown"]]);
  });

  it("takes grouped slots out of their old Superset and dissolves what is left of one slot", () => {
    const { api, template, slots, list } = setup();
    const [bench, fly, row] = slots;
    api.groupSuperset(template.id, [bench.id, fly.id]);
    api.groupSuperset(template.id, [fly.id, row.id]);
    expect(blocksOf(list())).toEqual([["Bench Press"], ["Fly", "Row"], ["Curl"], ["Pushdown"]]);
  });
});

describe("migration to Supersets", () => {
  it("keeps a populated database's Exercise Slots as single slots", () => {
    const db = openTestDatabase({ version: 5 });
    const before = createAppDataApi(db, EXERCISES.map(bundled));
    const program = seedAtOldVersion(db, () => before.createProgram({ name: "Upper Lower", goalProfile: "Strength" }));
    const upper = seedAtOldVersion(db, () => before.addWorkoutTemplate(program.id, "Upper A"));
    // Exercise Slots as the previous schema stored them; today's API reads the new column.
    db.run(sql`INSERT INTO exercise_slots (id, workout_template_id, position, exercise_id, sets, prescribed_for, target_min, target_max, rir, rest_seconds, load_kg)
      VALUES ('s1', ${upper.id}, 0, 'Bench Press', 5, 'external', 3, 5, 1, 200, 80), ('s2', ${upper.id}, 1, 'Row', 3, 'external', 6, 12, NULL, 120, NULL)`);
    migrateToLatest(db);
    const api = createAppDataApi(db, EXERCISES.map(bundled));
    const slots = api.listExerciseSlots(upper.id);
    expect(slots.map((s) => [s.exerciseId, s.supersetId])).toEqual([
      ["Bench Press", null],
      ["Row", null],
    ]);
    expect(slots[0]).toMatchObject({ sets: 5, min: 3, max: 5, rir: 1, restSeconds: 200, loadKg: 80 });
    expect(
      api.groupSuperset(
        upper.id,
        slots.map((s) => s.id),
      ),
    ).toEqual(expect.any(String));
  });
});
