import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoadType } from "../domain/exercise-enrichment";
import { presetSettings } from "../domain/gym-profile";
import { measured } from "../domain/set-prescription";
import { kg } from "../domain/units";
import { createAppDataApi, type BundledExercise } from "./api";
import { openTestDatabase } from "./testing";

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

const setup = (file?: string) => {
  const api = createAppDataApi(openTestDatabase(file ? { file } : {}), [exercise("Bench Press"), exercise("Curl", "external", ["biceps"])]);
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
    perform(api as Api, at(3, 3));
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
    perform(api as Api, at(3, 3));
    expect(api.hasNewWeeklyReview()).toBe(true);
  });

  it("is no longer new once seen, until the next week's review", () => {
    const api = setup();
    perform(api, at(3, 3));
    api.markWeeklyReviewSeen();
    expect(api.hasNewWeeklyReview()).toBe(false);
    // The following Monday 00:00 the week of 9 March is the last one.
    perform(api, at(3, 10));
    vi.setSystemTime(new Date(2026, 2, 15, 23, 59).getTime());
    expect(api.hasNewWeeklyReview()).toBe(false);
    vi.setSystemTime(new Date(2026, 2, 16, 0, 0).getTime());
    expect(api.hasNewWeeklyReview()).toBe(true);
    api.markWeeklyReviewSeen();
    expect(api.hasNewWeeklyReview()).toBe(false);
  });

  it("stays seen after the database is opened again", () => {
    const directory = mkdtempSync(join(tmpdir(), "weekly-review-"));
    const file = join(directory, "app.db");
    const api = setup(file);
    perform(api, at(3, 3));
    api.markWeeklyReviewSeen();
    expect(setup(file).hasNewWeeklyReview()).toBe(false);
    rmSync(directory, { recursive: true });
  });

  it("leaves the pending onboarding step as it was, and is left by it", () => {
    const api = setup();
    perform(api, at(3, 3));
    api.setPendingOnboardingStep("starter-program");
    api.markWeeklyReviewSeen();
    expect(api.getPendingOnboardingStep()).toBe("starter-program");
    api.setPendingOnboardingStep(null);
    expect(api.hasNewWeeklyReview()).toBe(false);
    api.setPendingOnboardingStep("weigh-in");
    expect(api.hasNewWeeklyReview()).toBe(false);
    expect(api.getPendingOnboardingStep()).toBe("weigh-in");
  });
});
