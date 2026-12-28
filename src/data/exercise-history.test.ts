import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoadType } from "../domain/exercise-enrichment";
import { personalRecords, personalRecordsSet } from "../domain/personal-records";
import { presetSettings } from "../domain/gym-profile";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "./api";
import { openTestDatabase } from "./testing";
import { kg, km } from "../domain/units";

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
  for (const [loadKg, amount] of sets)
    api.recordSetLog(bench.id, { setType: "working", measure: "reps", amount, loadKg: kg(loadKg), rir: null });
  api.recordSetLog(api.addSessionExercise(session.id, "Fly").id, {
    setType: "working",
    measure: "reps",
    amount: 12,
    loadKg: kg(10),
    rir: null,
  });
  api.finishSession(session.id);
  return api.getSession(session.id)!;
};

const records = (api: AppDataApi) => personalRecords(api.getExerciseHistory("Bench_Press"), "external");
const set = (api: AppDataApi, sessionId: string) =>
  personalRecordsSet(api.getExerciseHistory("Bench_Press"), sessionId, "external").map((r) => r.kind);

describe("an Exercise's history", () => {
  it("knows the body weight moved on each Session's day once there are Weigh-ins", () => {
    const api = setup();
    api.updateExercise("Bench_Press", { ...api.getExercise("Bench_Press")!, loadType: "bodyweight" });
    const before = perform(api, [[0, 5]]);
    vi.setSystemTime(START + DAY);
    api.addWeighIn({ weightKg: kg(80), recordedAt: START + DAY });
    const light = perform(api, [[10, 5]]);
    perform(api, [[20, 5]]);
    const history = api.getExerciseHistory("Bench_Press");
    expect(history.map((p) => p.bodyWeightKg)).toEqual([null, 51.2, 51.2]);
    expect(history.slice(0, 2).map((p) => p.sessionId)).toEqual([before.id, light.id]);
    // (64% of 80 kg, as a push moves, + 20 kg added) × 5 reps.
    expect(personalRecords(history, "bodyweight").sessionVolumeKg).toBeCloseTo(356);
  });

  it("is what each finished Session did with it, oldest first, without the other Exercises or the unfinished Session", () => {
    const api = setup();
    const first = perform(api, [[60, 8]]);
    const second = perform(api, [[62.5, 6]]);
    const unfinished = api.startSession();
    api.recordSetLog(api.addSessionExercise(unfinished.id, "Bench_Press").id, {
      setType: "working",
      measure: "reps",
      amount: 5,
      loadKg: kg(100),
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
    api.recordSetLog(bench.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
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
    api.updateSetLog(wrong.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
    expect(records(api).loadKg).toBe(65);
    expect(set(api, third.id)).toContain("load");

    api.deleteSetLog(third.exercises[0].setLogs[0].id);
    expect(records(api).loadKg).toBe(62.5);

    api.deleteSession(typo.id);
    expect(records(api).loadKg).toBe(first.exercises[0].setLogs[0].loadKg);
  });
});

describe("an Exercise's Cardio Logs", () => {
  const bundled = createAppDataApi(openTestDatabase())
    .listExercises({})
    .filter((e) => e.loadType === "distance")
    .map((e) => e.id);

  const withBundled = () => {
    const api = createAppDataApi(openTestDatabase());
    api.createGymProfile(presetSettings("commercial"));
    return api;
  };
  /** A finished freestyle Session on its own day with one Cardio Log for each distance. */
  const cardio = (api: AppDataApi, exerciseId: string, distances: (number | null)[], { finish = true } = {}) => {
    vi.setSystemTime(START + day++ * DAY);
    const session = api.startSession();
    for (const distanceKm of distances) {
      api.addCardioLog(session.id, {
        exerciseId,
        durationSeconds: 600,
        distanceKm: distanceKm === null ? null : km(distanceKm),
        intensity: "moderate",
      });
    }
    if (finish) api.finishSession(session.id);
    return session.id;
  };

  it("covers the bundled distance Exercises", () => {
    expect(bundled.length).toBeGreaterThanOrEqual(11);
  });

  it.each(bundled)("give the longest distance Personal Record of %s", (id) => {
    const api = withBundled();
    const first = cardio(api, id, [1]);
    const second = cardio(api, id, [2, 1.5]);
    const history = api.getExerciseHistory(id);
    expect(history).toMatchObject([
      { sessionId: first, startedAt: START, loadType: "distance", cardioDistancesKm: [1], setLogs: [] },
      { sessionId: second, cardioDistancesKm: [2, 1.5] },
    ]);
    expect(personalRecords(history, "distance").distanceKm).toBe(2);
    expect(personalRecordsSet(history, second, "distance")).toEqual([{ kind: "distance", km: 2, previousKm: 1 }]);
  });

  it("are read in the order of their Sessions among the distance Set Logs", () => {
    const api = withBundled();
    const sets = (kilometres: number) => {
      vi.setSystemTime(START + day++ * DAY);
      const session = api.startSession();
      api.recordSetLog(api.addSessionExercise(session.id, "Rowing_Stationary").id, {
        setType: "working",
        measure: "km",
        amount: km(kilometres),
        loadKg: null,
        rir: null,
      });
      api.finishSession(session.id);
      return session.id;
    };
    const ids = [cardio(api, "Rowing_Stationary", [1]), sets(2), cardio(api, "Rowing_Stationary", [3]), sets(4)];
    const history = api.getExerciseHistory("Rowing_Stationary");
    expect(history.map((p) => p.sessionId)).toEqual(ids);
    expect(ids.slice(1).map((id) => personalRecordsSet(history, id, "distance"))).toEqual([
      [{ kind: "distance", km: 2, previousKm: 1 }],
      [{ kind: "distance", km: 3, previousKm: 2 }],
      [{ kind: "distance", km: 4, previousKm: 3 }],
    ]);
  });

  it("without a distance, of another Exercise or of an unfinished Session are left out", () => {
    const api = withBundled();
    cardio(api, "Rowing_Stationary", [null]);
    cardio(api, "Bicycling", [9]);
    cardio(api, "Rowing_Stationary", [5], { finish: false });
    expect(api.getExerciseHistory("Rowing_Stationary")).toEqual([]);
  });

  it("are recomputed when their Session is deleted", () => {
    const api = withBundled();
    cardio(api, "Bicycling", [1]);
    const long = cardio(api, "Bicycling", [5]);
    api.deleteSession(long);
    expect(personalRecords(api.getExerciseHistory("Bicycling"), "distance").distanceKm).toBe(1);
  });

  it("are left out while the Exercise's Load Type is not distance, since a Cardio Log keeps none of its own", () => {
    const api = withBundled();
    cardio(api, "Bicycling", [5]);
    api.updateExercise("Bicycling", { ...api.getExercise("Bicycling")!, loadType: "time" });
    expect(api.getExerciseHistory("Bicycling")).toEqual([]);
    api.resetExercise("Bicycling");
    expect(api.getExerciseHistory("Bicycling")).toHaveLength(1);
  });
});
