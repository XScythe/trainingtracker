import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoadType } from "../domain/exercise-enrichment";
import { presetSettings } from "../domain/gym-profile";
import { createAppDataApi, type BundledExercise } from "./api";
import { openTestDatabase } from "./testing";

const exercise = (name: string, loadType: LoadType = "external"): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType,
  unilateral: false,
  cues: [],
});

/** A Program with Upper A (Bench Press) and Lower A (Plank). */
const setup = () => {
  const db = openTestDatabase();
  const api = createAppDataApi(db, [exercise("Bench Press"), exercise("Plank", "time")]);
  api.createGymProfile(presetSettings("commercial"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  const lower = api.addWorkoutTemplate(program.id, "Lower A");
  api.addExerciseSlot(upper.id, "Bench_Press");
  api.addExerciseSlot(lower.id, "Plank");
  return { db, api, upper, lower };
};

type Api = ReturnType<typeof setup>["api"];
const DAY = 86_400_000;
let day = 0;
beforeEach(() => {
  day = 0;
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 0, 1));
});
afterEach(() => vi.useRealTimers());

/** A finished Session on its own day, after the ones before it, with one working set per entry of `sets` on its first Exercise. */
const perform = (api: Api, workoutTemplateId: string | null, sets: [loadKg: number, reps: number][] = [[60, 8]]) => {
  vi.setSystemTime(Date.UTC(2026, 0, 1) + day++ * DAY);
  const session = api.startSession({ workoutTemplateId });
  const [first] = workoutTemplateId === null ? [api.addSessionExercise(session.id, "Bench_Press")] : session.exercises;
  for (const [loadKg, amount] of sets) {
    api.recordSetLog(first.id, {
      setType: "working",
      amount: first.measure === "reps" ? amount : 30,
      loadKg: first.loadType === "external" ? loadKg : null,
      rir: null,
    });
  }
  vi.advanceTimersByTime(45 * 60_000);
  api.finishSession(session.id);
  return api.getSession(session.id)!;
};

describe("Session history", () => {
  it("lists finished Sessions newest first, with their Set Logs, and leaves out the unfinished one", () => {
    const { api, upper, lower } = setup();
    const first = perform(api, upper.id);
    const second = perform(api, lower.id);
    const third = perform(api, null);
    api.startSession({ workoutTemplateId: upper.id });
    const listed = api.listSessions();
    expect(listed.map((s) => s.id)).toEqual([third.id, second.id, first.id]);
    expect(listed[2]).toMatchObject({
      title: "Upper A",
      exercises: [{ exerciseName: "Bench Press", setLogs: [{ amount: 8, loadKg: 60 }] }],
    });
    expect(listed[2].endedAt! - listed[2].startedAt).toBe(45 * 60_000);
  });

  it("is empty before the first Session is finished", () => {
    expect(setup().api.listSessions()).toEqual([]);
  });

  it("finds the previous Session of the same Workout Template: the latest finished one before it", () => {
    const { api, upper, lower } = setup();
    const a = perform(api, upper.id);
    perform(api, lower.id);
    const b = perform(api, upper.id);
    perform(api, null);
    const c = perform(api, upper.id);
    expect(api.getPreviousSession(a.id)).toBeNull();
    expect(api.getPreviousSession(b.id)?.id).toBe(a.id);
    expect(api.getPreviousSession(c.id)?.id).toBe(b.id);
  });

  it("has no previous Session for a freestyle Session, and none for an unknown one", () => {
    const { api, upper } = setup();
    perform(api, upper.id);
    expect(api.getPreviousSession(perform(api, null).id)).toBeNull();
    expect(api.getPreviousSession("missing")).toBeNull();
  });

  it("is not fooled by an unfinished Session of the same Workout Template", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id);
    const running = api.startSession({ workoutTemplateId: upper.id });
    expect(api.getPreviousSession(running.id)?.id).toBe(done.id);
    api.finishSession(running.id);
    expect(api.getPreviousSession(done.id)).toBeNull();
  });
});

describe("editing past Sessions", () => {
  it("edits a Set Log of a finished Session in place, keeping its place among the others", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id, [
      [60, 8],
      [60, 7],
    ]);
    const [one, two] = done.exercises[0].setLogs;
    const edited = api.updateSetLog(one.id, { setType: "failure", amount: 9, loadKg: 62.5, rir: 0 });
    expect(edited).toMatchObject({
      id: one.id,
      setType: "failure",
      measure: "reps",
      amount: 9,
      loadKg: 62.5,
      rir: 0,
      recordedAt: one.recordedAt,
    });
    expect(api.getSession(done.id)!.exercises[0].setLogs).toEqual([edited, two]);
  });

  it("rejects an invalid edit and changes nothing", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id);
    const [log] = done.exercises[0].setLogs;
    expect(() => api.updateSetLog(log.id, { setType: "working", amount: 8, loadKg: null, rir: null })).toThrow(/load is required/);
    expect(() => api.updateSetLog(log.id, { setType: "working", amount: 8, loadKg: 60, rir: 6 })).toThrow(/RIR/);
    expect(() => api.updateSetLog("missing", { setType: "working", amount: 8, loadKg: 60, rir: null })).toThrow(/no Set Log/);
    expect(api.getSession(done.id)!.exercises[0].setLogs).toEqual([log]);
  });

  it("deletes one Set Log of a finished Session and keeps the rest", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id, [
      [60, 8],
      [65, 6],
    ]);
    const [one, two] = done.exercises[0].setLogs;
    api.deleteSetLog(one.id);
    expect(api.getSession(done.id)!.exercises[0].setLogs).toEqual([two]);
    expect(() => api.deleteSetLog(one.id)).toThrow(/no Set Log/);
  });

  it("deletes a whole Session with its Exercises and Set Logs, and nothing of another Session", () => {
    const { api, upper } = setup();
    const keep = perform(api, upper.id);
    const gone = perform(api, upper.id, [
      [60, 8],
      [65, 6],
    ]);
    api.deleteSession(gone.id);
    expect(api.getSession(gone.id)).toBeNull();
    // Through the public API alone: the other Session is whole, and the deleted one's Exercises and Set Logs are not found anywhere.
    expect(api.listSessions()).toEqual([keep]);
    expect(api.getSession(keep.id)).toEqual(keep);
    expect(api.listSessions().flatMap((s) => s.exercises.flatMap((e) => e.setLogs.map((l) => l.id)))).toEqual(
      keep.exercises.flatMap((e) => e.setLogs.map((l) => l.id)),
    );
    for (const log of gone.exercises[0].setLogs) expect(() => api.deleteSetLog(log.id)).toThrow(/no Set Log/);
    expect(() => api.deleteSession(gone.id)).toThrow(/no Session/);
  });

  it("also deletes the unfinished Session, which frees the slot for a new one", () => {
    const { api, upper } = setup();
    const running = api.startSession({ workoutTemplateId: upper.id });
    api.deleteSession(running.id);
    expect(api.getUnfinishedSession()).toBeNull();
    expect(() => api.startSession()).not.toThrow();
  });

  it("moves Next Up back when its Session is deleted, and leaves it when only a Set Log is edited or deleted", () => {
    const { api, upper, lower } = setup();
    const push = perform(api, upper.id, [
      [60, 8],
      [60, 8],
    ]);
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(lower.id);
    api.deleteSetLog(push.exercises[0].setLogs[0].id);
    api.updateSetLog(push.exercises[0].setLogs[1].id, { setType: "working", amount: 5, loadKg: 70, rir: null });
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(lower.id);
    api.deleteSession(push.id);
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(upper.id);
  });
});

/** What a Progression Suggestion for the next Session will be derived from is the last time's Set Logs: the previous Session of the same Workout Template. */
describe("the previous Session a Progression Suggestion is derived from, after editing past Sessions", () => {
  const lastTime = (api: Api, id: string) => api.getPreviousSession(id)?.exercises[0].setLogs.map((l) => [l.loadKg, l.amount]);

  it("reflects an edited Set Log, in the previous Session and in the history list", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id, [
      [60, 8],
      [60, 8],
    ]);
    const next = api.startSession({ workoutTemplateId: upper.id });
    expect(lastTime(api, next.id)).toEqual([
      [60, 8],
      [60, 8],
    ]);
    api.updateSetLog(done.exercises[0].setLogs[1].id, { setType: "working", amount: 10, loadKg: 62.5, rir: 1 });
    expect(lastTime(api, next.id)).toEqual([
      [60, 8],
      [62.5, 10],
    ]);
    expect(api.listSessions()[0].exercises[0].setLogs.map((l) => [l.loadKg, l.amount])).toEqual(lastTime(api, next.id));
  });

  it("reflects a deleted Set Log, and a previous Session left with none", () => {
    const { api, upper } = setup();
    const done = perform(api, upper.id, [
      [60, 8],
      [65, 6],
    ]);
    const next = api.startSession({ workoutTemplateId: upper.id });
    api.deleteSetLog(done.exercises[0].setLogs[0].id);
    expect(lastTime(api, next.id)).toEqual([[65, 6]]);
    api.deleteSetLog(done.exercises[0].setLogs[1].id);
    expect(lastTime(api, next.id)).toEqual([]);
    expect(api.getPreviousSession(next.id)?.id).toBe(done.id);
  });

  it("reflects a deleted Session: the one before it becomes last time, and with none there is no last time", () => {
    const { api, upper } = setup();
    const oldest = perform(api, upper.id, [[55, 10]]);
    const recent = perform(api, upper.id, [[60, 8]]);
    const next = api.startSession({ workoutTemplateId: upper.id });
    expect(api.getPreviousSession(next.id)?.id).toBe(recent.id);
    api.deleteSession(recent.id);
    expect(lastTime(api, next.id)).toEqual([[55, 10]]);
    api.deleteSession(oldest.id);
    expect(api.getPreviousSession(next.id)).toBeNull();
  });

  it("is not changed by editing a Session of another Workout Template or a freestyle one", () => {
    const { api, upper, lower } = setup();
    perform(api, upper.id, [[60, 8]]);
    const plank = perform(api, lower.id);
    const free = perform(api, null, [[30, 12]]);
    const next = api.startSession({ workoutTemplateId: upper.id });
    api.updateSetLog(plank.exercises[0].setLogs[0].id, { setType: "working", amount: 99, loadKg: null, rir: null });
    api.updateSetLog(free.exercises[0].setLogs[0].id, { setType: "working", amount: 1, loadKg: 1, rir: null });
    api.deleteSession(free.id);
    expect(lastTime(api, next.id)).toEqual([[60, 8]]);
  });
});
