import { describe, expect, it } from "vitest";
import { presetSettings } from "../domain/gym-profile";
import { createAppDataApi, type AppDataApi, type WorkoutTemplate } from "./api";
import * as schema from "./schema";
import { migrateToLatest, openTestDatabase, setWeightUnitAtOldVersion } from "./testing";

const setup = () => {
  const db = openTestDatabase();
  return { db, api: createAppDataApi(db, []) };
};
const names = (templates: { name: string }[]) => templates.map((t) => t.name);

describe("Programs", () => {
  it("creates a Program with a Goal Profile and makes the first one active", () => {
    const { api } = setup();
    expect(api.getActiveProgram()).toBeNull();
    const ppl = api.createProgram({ name: " Push Pull Legs ", goalProfile: "Hypertrophy" });
    const cut = api.createProgram({ name: "Cut", goalProfile: "Fat Loss" });
    expect(ppl).toMatchObject({ name: "Push Pull Legs", goalProfile: "Hypertrophy", active: true });
    expect(cut.active).toBe(false);
    expect(api.listPrograms().map((p) => p.name)).toEqual(["Push Pull Legs", "Cut"]);
  });

  it("rejects a blank name and a Goal Profile outside the five", () => {
    const { api } = setup();
    expect(() => api.createProgram({ name: "  ", goalProfile: "Strength" })).toThrow(RangeError);
    expect(() => api.createProgram({ name: "Bulk", goalProfile: "Bulking" as never })).toThrow(RangeError);
    expect(api.listPrograms()).toEqual([]);
  });

  it("renames a Program and changes its Goal Profile", () => {
    const { api } = setup();
    const p = api.createProgram({ name: "Base", goalProfile: "General Fitness" });
    api.updateProgram(p.id, { name: "Peak", goalProfile: "Strength" });
    expect(api.getProgram(p.id)).toMatchObject({ name: "Peak", goalProfile: "Strength", active: true });
    expect(() => api.updateProgram("nope", { name: "X", goalProfile: "Strength" })).toThrow(RangeError);
  });

  it("duplicates a Program with its Workout Templates and Exercise Slots, inactive, named as a copy", () => {
    const db = openTestDatabase();
    const api = createAppDataApi(db, [
      {
        id: "Bench",
        name: "Bench",
        equipment: "barbell",
        level: null,
        category: "strength",
        primaryMuscles: ["chest"],
        secondaryMuscles: [],
        instructions: [],
        movementPattern: "horizontal push",
        equipmentCategories: [],
        loadType: "external",
        unilateral: false,
        cues: [],
      },
    ]);
    const source = api.createProgram({ name: "Upper Lower", goalProfile: "Strength" });
    const [a, b] = ["Upper A", "Lower A"].map((n) => api.addWorkoutTemplate(source.id, n));
    const [first, second] = [api.addExerciseSlot(a.id, "Bench"), api.addExerciseSlot(a.id, "Bench")];
    api.updateSetPrescription(first.id, { ...first, sets: 5, loadKg: 60 as never });
    api.groupSuperset(a.id, [first.id, second.id]);
    api.addExerciseSlot(b.id, "Bench");

    const copy = api.duplicateProgram(source.id);

    expect(copy).toMatchObject({ name: "Upper Lower copy", goalProfile: "Strength", active: false });
    expect(copy.id).not.toBe(source.id);
    expect(api.listPrograms().map((p) => p.name)).toEqual(["Upper Lower", "Upper Lower copy"]);
    expect(api.getActiveProgram()?.id).toBe(source.id);
    const copied = api.listWorkoutTemplates(copy.id);
    expect(names(copied)).toEqual(["Upper A", "Lower A"]);
    expect(copied.map((t) => t.id)).not.toContain(a.id);
    const [copiedSlots, otherSlots] = copied.map((t) => api.listExerciseSlots(t.id));
    expect(copiedSlots).toMatchObject([{ sets: 5, loadKg: 60 }, { sets: 3 }]);
    expect(otherSlots).toHaveLength(1);
    // The copy's Superset has an id of its own, so ungrouping it leaves the original grouped.
    expect(copiedSlots[0].supersetId).not.toBeNull();
    expect(copiedSlots[0].supersetId).toBe(copiedSlots[1].supersetId);
    expect(copiedSlots[0].supersetId).not.toBe(api.listExerciseSlots(a.id)[0].supersetId);
    // The original is untouched.
    expect(names(api.listWorkoutTemplates(source.id))).toEqual(["Upper A", "Lower A"]);
    expect(api.listExerciseSlots(a.id)).toHaveLength(2);
    expect(() => api.duplicateProgram("nope")).toThrow(RangeError);
  });

  it("duplicates an empty Program", () => {
    const { api } = setup();
    const source = api.createProgram({ name: "Empty", goalProfile: "Fat Loss" });
    const copy = api.duplicateProgram(source.id);
    expect(api.listWorkoutTemplates(copy.id)).toEqual([]);
    expect(api.listPrograms().map((p) => p.name)).toEqual(["Empty", "Empty copy"]);
  });

  it("keeps exactly one Program active, or none", () => {
    const { api } = setup();
    const a = api.createProgram({ name: "A", goalProfile: "Strength" });
    const b = api.createProgram({ name: "B", goalProfile: "Strength" });
    api.setActiveProgram(b.id);
    expect(
      api
        .listPrograms()
        .filter((p) => p.active)
        .map((p) => p.id),
    ).toEqual([b.id]);
    api.setActiveProgram(null);
    expect(api.getActiveProgram()).toBeNull();
    api.setActiveProgram(a.id);
    expect(api.getActiveProgram()?.id).toBe(a.id);
    expect(() => api.setActiveProgram("nope")).toThrow(RangeError);
    expect(api.getActiveProgram()?.id).toBe(a.id);
  });

  it("deletes a Program with its Workout Templates, leaving none active when it was the active one", () => {
    const { api } = setup();
    const a = api.createProgram({ name: "A", goalProfile: "Strength" });
    const b = api.createProgram({ name: "B", goalProfile: "Strength" });
    api.addWorkoutTemplate(a.id, "Upper A");
    api.deleteProgram(a.id);
    expect(api.listPrograms().map((p) => p.id)).toEqual([b.id]);
    expect(api.getActiveProgram()).toBeNull();
    expect(api.listWorkoutTemplates(a.id)).toEqual([]);
    expect(api.getProgram(a.id)).toBeNull();
  });
});

describe("Workout Templates", () => {
  const withProgram = () => {
    const ctx = setup();
    const program = ctx.api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    return { ...ctx, program };
  };

  it("adds Workout Templates in order", () => {
    const { api, program } = withProgram();
    const upper = api.addWorkoutTemplate(program.id, " Upper A ");
    api.addWorkoutTemplate(program.id, "Lower A");
    expect(upper).toMatchObject({ programId: program.id, name: "Upper A" });
    expect(names(api.listWorkoutTemplates(program.id))).toEqual(["Upper A", "Lower A"]);
    expect(() => api.addWorkoutTemplate(program.id, "")).toThrow(RangeError);
    expect(() => api.addWorkoutTemplate("nope", "Upper B")).toThrow(RangeError);
  });

  it("renames a Workout Template", () => {
    const { api, program } = withProgram();
    const t = api.addWorkoutTemplate(program.id, "Upper A");
    api.renameWorkoutTemplate(t.id, "Push");
    expect(names(api.listWorkoutTemplates(program.id))).toEqual(["Push"]);
    expect(() => api.renameWorkoutTemplate(t.id, " ")).toThrow(RangeError);
    expect(() => api.renameWorkoutTemplate("nope", "Pull")).toThrow(RangeError);
  });

  it("reorders Workout Templates and keeps adding after the last", () => {
    const { api, program } = withProgram();
    const a = api.addWorkoutTemplate(program.id, "Upper A");
    const b = api.addWorkoutTemplate(program.id, "Lower A");
    const c = api.addWorkoutTemplate(program.id, "Upper B");
    api.reorderWorkoutTemplates(program.id, [c.id, a.id, b.id]);
    expect(names(api.listWorkoutTemplates(program.id))).toEqual(["Upper B", "Upper A", "Lower A"]);
    api.addWorkoutTemplate(program.id, "Lower B");
    expect(names(api.listWorkoutTemplates(program.id))).toEqual(["Upper B", "Upper A", "Lower A", "Lower B"]);
  });

  it("refuses an order that is not exactly the Program's Workout Templates", () => {
    const { api, program } = withProgram();
    const a = api.addWorkoutTemplate(program.id, "Upper A");
    const b = api.addWorkoutTemplate(program.id, "Lower A");
    const other = api.addWorkoutTemplate(api.createProgram({ name: "Other", goalProfile: "Strength" }).id, "Full Body");
    expect(() => api.reorderWorkoutTemplates(program.id, [b.id])).toThrow(RangeError);
    expect(() => api.reorderWorkoutTemplates(program.id, [b.id, b.id])).toThrow(RangeError);
    expect(() => api.reorderWorkoutTemplates(program.id, [b.id, other.id])).toThrow(RangeError);
    expect(api.listWorkoutTemplates(program.id).map((t) => t.id)).toEqual([a.id, b.id]);
  });

  /** Everything the user edits on a Workout Template: all of it but its identity. */
  const editable = ({ id: _id, ...content }: WorkoutTemplate) => content;
  const expectCopyOf = (api: AppDataApi, sourceId: string, copy: WorkoutTemplate) => {
    const source = api.listWorkoutTemplates(copy.programId).find((t) => t.id === sourceId)!;
    expect(copy.id).not.toBe(source.id);
    expect(editable(copy)).toEqual(editable(source));
    const order = api.listWorkoutTemplates(copy.programId).map((t) => t.id);
    expect(order.indexOf(copy.id)).toBe(order.indexOf(source.id) + 1);
  };

  it("duplicates a Workout Template right after the original, copying what it holds", () => {
    const { api, program } = withProgram();
    const a = api.addWorkoutTemplate(program.id, "Upper A");
    api.addWorkoutTemplate(program.id, "Lower A");
    const copy = api.duplicateWorkoutTemplate(a.id);
    expect(copy).toMatchObject({ programId: program.id, name: "Upper A" });
    expectCopyOf(api, a.id, copy);
    expect(names(api.listWorkoutTemplates(program.id))).toEqual(["Upper A", "Upper A", "Lower A"]);
    expect(() => api.duplicateWorkoutTemplate("nope")).toThrow(RangeError);
  });

  it("copies the editable content on a repeat duplicate and on a copy of a copy", () => {
    const { api, program } = withProgram();
    const a = api.addWorkoutTemplate(program.id, "Upper A");
    const first = api.duplicateWorkoutTemplate(a.id);
    const second = api.duplicateWorkoutTemplate(a.id);
    expectCopyOf(api, a.id, second);
    const ofCopy = api.duplicateWorkoutTemplate(first.id);
    expectCopyOf(api, first.id, ofCopy);
    expect(new Set([a.id, first.id, second.id, ofCopy.id]).size).toBe(4);
    expect(api.listWorkoutTemplates(program.id).map((t) => t.id)).toEqual([a.id, second.id, first.id, ofCopy.id]);
  });

  it("copies a renamed Workout Template's current name", () => {
    const { api, program } = withProgram();
    const a = api.addWorkoutTemplate(program.id, "Upper A");
    api.renameWorkoutTemplate(a.id, "Push");
    const copy = api.duplicateWorkoutTemplate(a.id);
    expect(copy.name).toBe("Push");
    expectCopyOf(api, a.id, copy);
  });

  it("copies a name that already ends in copy unchanged", () => {
    const { api, program } = withProgram();
    const a = api.addWorkoutTemplate(program.id, "Upper A copy");
    expect(api.duplicateWorkoutTemplate(a.id).name).toBe("Upper A copy");
  });

  it("duplicates in place after earlier Workout Templates were deleted", () => {
    const { api, program } = withProgram();
    const [a, b] = ["Upper A", "Lower A", "Upper B", "Lower B"].map((n) => api.addWorkoutTemplate(program.id, n));
    api.deleteWorkoutTemplate(a.id);
    api.deleteWorkoutTemplate(b.id);
    const upperB = api.listWorkoutTemplates(program.id)[0];
    const copy = api.duplicateWorkoutTemplate(upperB.id);
    expectCopyOf(api, upperB.id, copy);
    expect(names(api.listWorkoutTemplates(program.id))).toEqual(["Upper B", "Upper B", "Lower B"]);
  });

  it("duplicates in place after a reorder", () => {
    const { api, program } = withProgram();
    const [a, b, c] = ["Upper A", "Lower A", "Upper B"].map((n) => api.addWorkoutTemplate(program.id, n));
    api.reorderWorkoutTemplates(program.id, [c.id, a.id, b.id]);
    const copy = api.duplicateWorkoutTemplate(a.id);
    expectCopyOf(api, a.id, copy);
    expect(api.listWorkoutTemplates(program.id).map((t) => t.id)).toEqual([c.id, a.id, copy.id, b.id]);
  });

  it("deletes a Workout Template", () => {
    const { api, program } = withProgram();
    const a = api.addWorkoutTemplate(program.id, "Upper A");
    api.addWorkoutTemplate(program.id, "Lower A");
    api.deleteWorkoutTemplate(a.id);
    expect(names(api.listWorkoutTemplates(program.id))).toEqual(["Lower A"]);
    expect(() => api.deleteWorkoutTemplate(a.id)).toThrow(RangeError);
  });
});

describe("Next Up", () => {
  it("is nothing without an active Program", () => {
    const { api } = setup();
    expect(api.getNextUp()).toBeNull();
    const p = api.createProgram({ name: "A", goalProfile: "Strength" });
    api.setActiveProgram(null);
    api.addWorkoutTemplate(p.id, "Upper A");
    expect(api.getNextUp()).toBeNull();
  });

  it("names the active Program, with no Workout Template until one is added", () => {
    const { api } = setup();
    const p = api.createProgram({ name: "A", goalProfile: "Strength" });
    expect(api.getNextUp()).toEqual({ program: p, workoutTemplate: null });
  });

  it("is the active Program's first Workout Template before any Session", () => {
    const { api } = setup();
    const p = api.createProgram({ name: "A", goalProfile: "Strength" });
    const upper = api.addWorkoutTemplate(p.id, "Upper A");
    api.addWorkoutTemplate(p.id, "Lower A");
    expect(api.getNextUp()?.workoutTemplate).toEqual(upper);
  });

  it("follows the Workout Template of the most recent finished Session", () => {
    const { api } = setup();
    const p = api.createProgram({ name: "A", goalProfile: "Strength" });
    const upper = api.addWorkoutTemplate(p.id, "Upper A");
    const lower = api.addWorkoutTemplate(p.id, "Lower A");
    for (const workoutTemplateId of [lower.id, upper.id, null]) api.finishSession(api.startSession({ workoutTemplateId }).id);
    // Unfinished: Next Up advances only when a Session is finished.
    api.startSession({ workoutTemplateId: lower.id });
    expect(api.getNextUp()?.workoutTemplate).toEqual(lower);
  });
});

describe("Sessions and Program edits", () => {
  it("keep a past Session's Workout Template reference when the template or its Program is edited or deleted", () => {
    const { api } = setup();
    const p = api.createProgram({ name: "A", goalProfile: "Strength" });
    const upper = api.addWorkoutTemplate(p.id, "Upper A");
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.finishSession(session.id);
    api.renameWorkoutTemplate(upper.id, "Push");
    api.deleteWorkoutTemplate(upper.id);
    api.deleteProgram(p.id);
    expect(api.getSession(session.id)).toMatchObject({ id: session.id, workoutTemplateId: upper.id, title: "Upper A" });
  });

  it("migrates a populated database to the schema with Programs, Workout Templates and Sessions", () => {
    const db = openTestDatabase({ version: 3 });
    const before = createAppDataApi(db, []);
    setWeightUnitAtOldVersion(db, "kg");
    before.createGymProfile(presetSettings("home-dumbbells"));
    migrateToLatest(db);
    const api = createAppDataApi(db, []);
    expect(api.getWeightUnit()).toBe("kg");
    expect(api.getActiveGymProfile()?.name).toBe("Home dumbbells");
    const p = api.createProgram({ name: "A", goalProfile: "Muscular Endurance" });
    const t = api.addWorkoutTemplate(p.id, "Full Body");
    db.insert(schema.sessions).values({ id: "s1", workoutTemplateId: t.id, startedAt: 1 }).run();
    expect(api.getNextUp()?.workoutTemplate).toEqual(t);
  });
});
