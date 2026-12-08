import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoadType } from "../domain/exercise-enrichment";
import { personalRecords, personalRecordsSet } from "../domain/personal-records";
import { presetSettings } from "../domain/gym-profile";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "./api";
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

const setup = () => {
  const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press"), exercise("Fly")]);
  api.createGymProfile(presetSettings("commercial"));
  return api;
};

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 1);
let day = 0;
beforeEach(() => {
  day = 0;
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => vi.useRealTimers());

/** A finished freestyle Session on its own day with these Bench Press sets of [kg, reps], and a Fly set. */
const perform = (api: AppDataApi, sets: [loadKg: number, reps: number][]) => {
  vi.setSystemTime(START + day++ * DAY);
  const session = api.startSession();
  const bench = api.addSessionExercise(session.id, "Bench_Press");
  for (const [loadKg, amount] of sets) api.recordSetLog(bench.id, { setType: "working", amount, loadKg, rir: null });
  api.recordSetLog(api.addSessionExercise(session.id, "Fly").id, { setType: "working", amount: 12, loadKg: 10, rir: null });
  api.finishSession(session.id);
  return api.getSession(session.id)!;
};

const records = (api: AppDataApi) => personalRecords(api.getExerciseHistory("Bench_Press"), "external");
const set = (api: AppDataApi, sessionId: string) =>
  personalRecordsSet(api.getExerciseHistory("Bench_Press"), sessionId, "external").map((r) => r.kind);

describe("an Exercise's history", () => {
  it("is what each finished Session did with it, oldest first, without the other Exercises or the unfinished Session", () => {
    const api = setup();
    const first = perform(api, [[60, 8]]);
    const second = perform(api, [[62.5, 6]]);
    const unfinished = api.startSession();
    api.recordSetLog(api.addSessionExercise(unfinished.id, "Bench_Press").id, {
      setType: "working",
      amount: 5,
      loadKg: 100,
      rir: null,
    });
    expect(api.getExerciseHistory("Bench_Press")).toMatchObject([
      { sessionId: first.id, startedAt: START, loadType: "external", bodyWeightKg: null, setLogs: [{ loadKg: 60, amount: 8 }] },
      { sessionId: second.id, startedAt: START + DAY, loadType: "external", setLogs: [{ loadKg: 62.5, amount: 6 }] },
    ]);
  });

  it("leaves out a Session where the Exercise has no Set Log, and keeps a skipped one that has", () => {
    const api = setup();
    const empty = api.startSession();
    api.addSessionExercise(empty.id, "Bench_Press");
    api.finishSession(empty.id);
    const skipped = api.startSession();
    const bench = api.addSessionExercise(skipped.id, "Bench_Press");
    api.recordSetLog(bench.id, { setType: "working", amount: 8, loadKg: 60, rir: null });
    api.skipSessionExercise(bench.id);
    api.finishSession(skipped.id);
    expect(api.getExerciseHistory("Bench_Press").map((p) => p.sessionId)).toEqual([skipped.id]);
  });

  it("keeps the Load Type each Set Log was logged under after the Exercise's changes", () => {
    const api = setup();
    perform(api, [[60, 8]]);
    api.updateExercise("Bench_Press", { ...api.getExercise("Bench_Press")!, loadType: "bodyweight" });
    expect(api.getExerciseHistory("Bench_Press")).toMatchObject([{ loadType: "external" }]);
    expect(personalRecords(api.getExerciseHistory("Bench_Press"), "bodyweight").loadKg).toBeNull();
  });

  it("recomputes the Personal Records when a Set Log is edited or deleted, and when a Session is deleted", () => {
    const api = setup();
    const first = perform(api, [[60, 8]]);
    const typo = perform(api, [
      [600, 8],
      [62.5, 8],
    ]);
    const third = perform(api, [[65, 8]]);
    expect(records(api).loadKg).toBe(600);
    expect(set(api, third.id)).toEqual([]);

    const [wrong] = typo.exercises[0].setLogs;
    api.updateSetLog(wrong.id, { setType: "working", amount: 8, loadKg: 60, rir: null });
    expect(records(api).loadKg).toBe(65);
    expect(set(api, third.id)).toContain("load");

    api.deleteSetLog(third.exercises[0].setLogs[0].id);
    expect(records(api).loadKg).toBe(62.5);

    api.deleteSession(typo.id);
    expect(records(api).loadKg).toBe(first.exercises[0].setLogs[0].loadKg);
  });
});
