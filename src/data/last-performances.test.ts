import { describe, expect, it } from "vitest";
import { km, kg } from "../domain/units";
import { createAppDataApi, type BundledExercise } from "./api";
import { openTestDatabase } from "./testing";

const exercise = (id: string, more: Partial<BundledExercise> = {}): BundledExercise => ({
  id,
  name: id,
  equipment: null,
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "isolation",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
  ...more,
});
const newApi = () => {
  const api = createAppDataApi(openTestDatabase(), [
    exercise("bench"),
    exercise("curl"),
    exercise("row", { movementPattern: "cardio", loadType: "distance" }),
    exercise("run", { movementPattern: "cardio", loadType: "distance" }),
  ]);
  return { api };
};
type Api = ReturnType<typeof newApi>["api"];
const log = (api: Api, id: string, amount: number, load: number, setType: "working" | "warm-up" = "working") =>
  api.recordSetLog(id, { setType, measure: "reps", amount, loadKg: kg(load), rir: null });

describe("listLastPerformances", () => {
  it("gives each Exercise's last finished Session with a Hard Set, the last done first", () => {
    const { api } = newApi();
    const first = api.startSession();
    log(api, api.addSessionExercise(first.id, "curl").id, 12, 10);
    log(api, api.addSessionExercise(first.id, "bench").id, 8, 60);
    api.finishSession(first.id);
    const second = api.startSession();
    const bench = api.addSessionExercise(second.id, "bench").id;
    log(api, bench, 10, 40, "warm-up");
    log(api, bench, 8, 62.5);
    log(api, api.addSessionExercise(second.id, "bench").id, 6, 65);
    // Only warmed up with, so not done.
    log(api, api.addSessionExercise(second.id, "curl").id, 5, 5, "warm-up");
    api.finishSession(second.id);
    const running = api.startSession();
    log(api, api.addSessionExercise(running.id, "curl").id, 3, 30);

    const last = api.listLastPerformances();
    expect(last.map(({ exerciseId, sessionId, sets }) => [exerciseId, sessionId, sets.map((s) => [s.amount, s.loadKg])])).toEqual([
      [
        "bench",
        second.id,
        [
          [8, 62.5],
          [6, 65],
        ],
      ],
      ["curl", first.id, [[12, 10]]],
    ]);
    expect(last[0].sets[0]).toMatchObject({ loadType: "external", measure: "reps" });
  });

  it("is empty before the first finished Session", () => expect(newApi().api.listLastPerformances()).toEqual([]));

  it("shows sets under the Load Type they were logged with, whatever the Exercise's is now", () => {
    const { api } = newApi();
    const session = api.startSession();
    log(api, api.addSessionExercise(session.id, "bench").id, 8, 60);
    api.finishSession(session.id);
    api.updateExercise("bench", { ...api.getExercise("bench")!, loadType: "assisted" });
    expect(api.listLastPerformances()[0].sets).toMatchObject([{ loadType: "external", loadKg: 60 }]);
  });
});

describe("listLastCardioLogs", () => {
  it("gives the last of each Exercise, newest first, the unfinished Session's too", () => {
    const { api } = newApi();
    const cardio = (sessionId: string, exerciseId: string, minutes: number) =>
      api.addCardioLog(sessionId, { exerciseId, durationSeconds: minutes * 60, distanceKm: km(2), intensity: "easy" });
    const first = api.startSession();
    cardio(first.id, "row", 10);
    cardio(first.id, "run", 15);
    api.finishSession(first.id);
    const running = api.startSession();
    cardio(running.id, "row", 20);
    cardio(running.id, "row", 25);
    expect(api.listLastCardioLogs().map((l) => [l.exerciseName, l.durationSeconds / 60, l.distanceKm])).toEqual([
      ["row", 25, 2],
      ["run", 15, 2],
    ]);
  });
});
