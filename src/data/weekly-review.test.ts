// test-inputs: none
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoadType } from "../domain/exercise-enrichment";
import { presetSettings } from "../domain/gym-profile";
import { measured } from "../domain/set-prescription";
import { kg } from "../domain/units";
import { lyftaDuration, lyftaSession, lyftaWorkbook, serialIn2024 } from "../domain/fixtures/synthetic-lyfta";
import { createAppDataApi, type BundledExercise } from "./api";
import { parseBackup, serializeBackup } from "../domain/backup";
import { createTestAppDataApi, openTestDatabase } from "./testing";

const exercise = (name: string, loadType: LoadType = "external", primaryMuscles = ["chest"]): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles,
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType,
  unilateral: false,
  cues: [],
});

const LIBRARY = [exercise("Bench Press"), exercise("Curl", "external", ["biceps"])];

const setup = (file?: string) => {
  const api = createAppDataApi(openTestDatabase(file ? { file } : {}), LIBRARY);
  api.createGymProfile(presetSettings("commercial"));
  api.setGoalProfile("Hypertrophy");
  api.setTrainingExperience("intermediate");
  return api;
};

type Api = ReturnType<typeof setup>;
const at = (month: number, day: number, hour = 18) => new Date(2026, month - 1, day, hour).getTime();
/** Wednesday 11 March 2026: the last completed week is Monday 2 to Sunday 8 March. */
const WEDNESDAY = at(3, 11, 12);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(WEDNESDAY);
});
afterEach(() => vi.useRealTimers());

/** A finished Session of Bench Press started at `startedAt`, with a working set per `[kg, reps, rir]`. */
const perform = (api: Api, startedAt: number, sets: [number, number, number | null][] = [[60, 8, null]]) => {
  const now = Date.now();
  vi.setSystemTime(startedAt);
  const session = api.startSession({ workoutTemplateId: null });
  const bench = api.addSessionExercise(session.id, "Bench_Press");
  for (const [loadKg, amount, rir] of sets) {
    api.recordSetLog(bench.id, { setType: "working", ...measured("reps", { amount }), loadKg: kg(loadKg), rir });
  }
  vi.advanceTimersByTime(45 * 60_000);
  api.finishSession(session.id);
  vi.setSystemTime(now);
};

describe("the Weekly Review of the last completed week", () => {
  it("needs a Goal Profile and a Training Experience, which its ranges come from", () => {
    const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press")]);
    perform(api, at(3, 3));
    expect(api.getWeeklyReview()).toBeNull();
    api.setGoalProfile("Hypertrophy");
    expect(api.getWeeklyReview()).toBeNull();
    api.setTrainingExperience("intermediate");
    expect(api.getWeeklyReview()).not.toBeNull();
  });

  it("is of the Monday to Sunday week before this one, from the Sessions finished in it", () => {
    const api = setup();
    perform(api, at(3, 3), [
      [60, 8, null],
      [60, 8, null],
    ]);
    perform(api, at(3, 9));
    perform(api, at(2, 24));
    const review = api.getWeeklyReview();
    expect(review?.weekStart).toBe(new Date(2026, 2, 2).getTime());
    expect(review?.trained).toBe(true);
    expect(review?.hardSets.find((m) => m.muscle === "chest")).toMatchObject({ sets: 2, standing: "under" });
  });

  it("does not read a Session still unfinished", () => {
    const api = setup();
    vi.setSystemTime(at(3, 3));
    const session = api.startSession({ workoutTemplateId: null });
    api.recordSetLog(api.addSessionExercise(session.id, "Bench_Press").id, {
      setType: "working",
      ...measured("reps", { amount: 8 }),
      loadKg: kg(60),
      rir: null,
    });
    vi.setSystemTime(WEDNESDAY);
    expect(api.getWeeklyReview()?.trained).toBe(false);
  });

  it("names the Exercises of a Deload from the logged Sessions, RIR included", () => {
    const api = setup();
    perform(api, at(2, 16), [[60, 8, 3]]);
    perform(api, at(2, 23), [[60, 8, 2]]);
    perform(api, at(3, 2), [[60, 8, 1]]);
    expect(api.getWeeklyReview()?.deload?.reasons.map((r) => [r.check, r.exerciseId])).toEqual([
      ["stall", "Bench_Press"],
      ["fatigue", "Bench_Press"],
    ]);
  });

  it("still reads the Sessions of an Excluded Exercise, since excluding one does not undo what was done with it", () => {
    const api = setup();
    perform(api, at(3, 3));
    api.excludeExercise("Bench_Press");
    expect(api.getWeeklyReview()?.hardSets.find((m) => m.muscle === "chest")?.sets).toBe(1);
  });
});

describe("a new Weekly Review", () => {
  it("is ready once the last week has a logged Session, and not before", () => {
    const api = setup();
    expect(api.hasNewWeeklyReview()).toBe(false);
    perform(api, at(3, 10));
    expect(api.hasNewWeeklyReview()).toBe(false);
    perform(api, at(3, 3));
    expect(api.hasNewWeeklyReview()).toBe(true);
  });

  it("is ready without a Goal Profile: the badge says there is a week to look at", () => {
    const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press")]);
    perform(api, at(3, 3));
    expect(api.hasNewWeeklyReview()).toBe(true);
  });

  it("is no longer new once seen, until the next week's review", () => {
    const api = setup();
    perform(api, at(3, 3));
    api.openWeeklyReview();
    expect(api.hasNewWeeklyReview()).toBe(false);
    // The following Monday 00:00 the week of 9 March is the last one.
    perform(api, at(3, 10));
    vi.setSystemTime(new Date(2026, 2, 15, 23, 59).getTime());
    expect(api.hasNewWeeklyReview()).toBe(false);
    vi.setSystemTime(new Date(2026, 2, 16, 0, 0).getTime());
    expect(api.hasNewWeeklyReview()).toBe(true);
    api.openWeeklyReview();
    expect(api.hasNewWeeklyReview()).toBe(false);
  });

  it("stays seen after the database is opened again", () => {
    const directory = mkdtempSync(join(tmpdir(), "weekly-review-"));
    const file = join(directory, "app.db");
    const api = setup(file);
    perform(api, at(3, 3));
    api.openWeeklyReview();
    expect(setup(file).hasNewWeeklyReview()).toBe(false);
    rmSync(directory, { recursive: true });
  });

  it("leaves the pending onboarding step as it was, and is left by it", () => {
    const api = setup();
    perform(api, at(3, 3));
    api.setPendingOnboardingStep("starter-program");
    api.openWeeklyReview();
    expect(api.getPendingOnboardingStep()).toBe("starter-program");
    api.setPendingOnboardingStep(null);
    expect(api.hasNewWeeklyReview()).toBe(false);
    api.setPendingOnboardingStep("weigh-in");
    expect(api.hasNewWeeklyReview()).toBe(false);
    expect(api.getPendingOnboardingStep()).toBe("weigh-in");
  });
});

describe("a Weekly Review that is not ready is not seen", () => {
  const photos = { read: async () => null, write: async (fileName: string) => fileName, remove: () => undefined };

  it("is still new when a Session started last week is finished after the empty review was opened", () => {
    const api = setup();
    expect(api.hasNewWeeklyReview()).toBe(false);
    expect(api.openWeeklyReview()?.ready).toBe(false);

    vi.setSystemTime(at(3, 3));
    const session = api.startSession({ workoutTemplateId: null });
    api.recordSetLog(api.addSessionExercise(session.id, "Bench_Press").id, {
      setType: "working",
      ...measured("reps", { amount: 8 }),
      loadKg: kg(60),
      rir: null,
    });
    vi.setSystemTime(WEDNESDAY);
    expect(api.hasNewWeeklyReview()).toBe(false);
    api.finishSession(session.id);
    expect(api.hasNewWeeklyReview()).toBe(true);
    expect(api.openWeeklyReview()?.ready).toBe(true);
    expect(api.hasNewWeeklyReview()).toBe(false);
  });

  it("is still new when last week's Sessions are imported after the empty review was opened", () => {
    const api = createTestAppDataApi();
    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("intermediate");
    vi.setSystemTime(new Date(2024, 4, 8, 12).getTime());
    expect(api.openWeeklyReview()?.ready).toBe(false);
    const rows = lyftaSession("Push", serialIn2024(5, 1, 9), lyftaDuration(0, 30, 0), [
      { Exercise: "Barbell Bench Press - Medium Grip", Weight: 50, Reps: 8 },
    ]);
    expect(api.importLyftaExport(lyftaWorkbook(rows))).toMatchObject({ imported: 1 });
    expect(api.hasNewWeeklyReview()).toBe(true);
  });

  it("is still new when a Backup of last week's Sessions is restored after the empty review was opened", async () => {
    const from = setup();
    perform(from, at(3, 3));
    const backup = parseBackup(serializeBackup(await from.createBackup(photos)));
    const api = setup();
    expect(api.openWeeklyReview()?.ready).toBe(false);
    await api.restoreBackup(backup, photos);
    expect(api.hasNewWeeklyReview()).toBe(true);
  });

  it("is seen once opened with a Weigh-in alone, and comes back with the week after", () => {
    const api = setup();
    api.addWeighIn({ weightKg: kg(80), recordedAt: at(3, 3, 8) });
    expect(api.hasNewWeeklyReview()).toBe(true);
    expect(api.openWeeklyReview()).toMatchObject({ ready: true, trained: false, trend: { trendKg: 80 } });
    expect(api.hasNewWeeklyReview()).toBe(false);
    vi.setSystemTime(new Date(2026, 2, 16, 0, 0).getTime());
    expect(api.hasNewWeeklyReview()).toBe(false);
  });

  it("is of the week the clock is in when it is read, so it is new the Monday after it was seen", () => {
    const api = setup();
    perform(api, at(3, 3));
    api.openWeeklyReview();
    perform(api, at(3, 10));
    vi.setSystemTime(new Date(2026, 2, 15, 23, 59).getTime());
    expect(api.hasNewWeeklyReview()).toBe(false);
    vi.setSystemTime(new Date(2026, 2, 16, 0, 0).getTime());
    expect(api.hasNewWeeklyReview()).toBe(true);
    expect(api.openWeeklyReview()?.weekStart).toBe(new Date(2026, 2, 9).getTime());
    expect(api.hasNewWeeklyReview()).toBe(false);
  });

  it("needs no Goal Profile to be new, and is not seen by opening it without one", () => {
    const api = createAppDataApi(openTestDatabase(), LIBRARY);
    perform(api, at(3, 3));
    expect(api.openWeeklyReview()).toBeNull();
    expect(api.hasNewWeeklyReview()).toBe(true);
  });
});

describe("a Weekly Review with a Weigh-in and no Session", () => {
  const weigh = (api: Api, weights: [number, number, number][]) => {
    for (const [weightKg, month, day] of weights) api.addWeighIn({ weightKg: kg(weightKg), recordedAt: at(month, day, 8) });
  };
  // [title, Weigh-ins, ready, trend, Insights]
  const cases: [string, [number, number, number][], boolean, boolean, string[]][] = [
    ["one recent Weigh-in", [[80, 3, 3]], true, true, []],
    [
      "a pair with a rate in the range",
      [
        [80, 2, 23],
        [80.3, 3, 2],
      ],
      true,
      true,
      [],
    ],
    [
      "a pair with a rate out of the range",
      [
        [80, 2, 23],
        [83, 3, 2],
      ],
      true,
      true,
      ["trend-weight"],
    ],
    ["only an older Weigh-in", [[80, 2, 20]], false, false, []],
    ["none", [], false, false, []],
  ];

  it.each(cases)("%s", (_, weights, ready, trend, insights) => {
    const api = setup();
    weigh(api, weights);
    const review = api.getWeeklyReview();
    expect(review).toMatchObject({ ready, trained: false });
    expect(review?.trend !== null).toBe(trend);
    expect(review?.insights.map((i) => i.check)).toEqual(insights);
    expect(api.hasNewWeeklyReview()).toBe(ready);
  });
});

describe("reading a Weekly Review", () => {
  const withHistory = (older: number) => {
    const db = openTestDatabase();
    const api = createAppDataApi(db, LIBRARY);
    api.createGymProfile(presetSettings("commercial"));
    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("intermediate");
    for (let i = 0; i < older; i++) perform(api, at(1, 1) + i * 3_600_000 * 24, [[60, 8, null]]);
    perform(api, at(3, 3));
    return { api, db };
  };
  /** How many times `read` loaded from a table: by default once for each Session whose Exercises it hydrated. */
  const reading = (db: ReturnType<typeof openTestDatabase>, read: () => unknown, table = "session_exercises") => {
    const client = db.$client as unknown as { prepare: (text: string) => unknown };
    const prepare = client.prepare.bind(client);
    let loads = 0;
    client.prepare = (text) => {
      if (text.toLowerCase().includes(`from "${table}"`)) loads += 1;
      return prepare(text);
    };
    try {
      read();
    } finally {
      client.prepare = prepare;
    }
    return loads;
  };

  it("loads only last week's Sessions for the badge, whatever the history", () => {
    const small = withHistory(2);
    const long = withHistory(40);
    expect(reading(small.db, () => small.api.hasNewWeeklyReview())).toBe(1);
    expect(reading(long.db, () => long.api.hasNewWeeklyReview())).toBe(1);
  });

  it("loads each Session once for the review", () => {
    const { api, db } = withHistory(40);
    expect(reading(db, () => api.getWeeklyReview())).toBe(41);
    expect(reading(db, () => api.openWeeklyReview())).toBe(41);
  });

  it.each(["hasNewWeeklyReview", "getWeeklyReview", "openWeeklyReview"] as const)("builds the Exercise library once for %s", (read) => {
    const { api, db } = withHistory(5);
    expect(reading(db, () => api[read](), "custom_exercises")).toBe(1);
  });
});
