// test-inputs: none
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { presetSettings } from "../domain/gym-profile";
import { measured } from "../domain/set-prescription";
import { kg } from "../domain/units";
import { createAppDataApi } from "./api";
import { openTestDatabase } from "./testing";

/** Wednesday 11 March 2026. */
const WEDNESDAY = new Date(2026, 2, 11, 18).getTime();
const DAY = 24 * 60 * 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(WEDNESDAY);
});
afterEach(() => vi.useRealTimers());

/** 12 working sets of a Custom Exercise for the chest, done last week and this week. */
const setup = ({ goal = true } = {}) => {
  const api = createAppDataApi(openTestDatabase(), []);
  api.createGymProfile(presetSettings("commercial"));
  if (goal) {
    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("intermediate");
  }
  const press = api.createCustomExercise({
    name: "Belt Press",
    movementPattern: "horizontal push",
    primaryMuscles: ["chest"],
    secondaryMuscles: [],
    equipment: "machine",
    requiredEquipment: ["machine"],
    loadType: "external",
    unilateral: false,
    notes: "",
    photoUri: null,
  });
  const perform = (startedAt: number) => {
    vi.setSystemTime(startedAt);
    const session = api.startSession({ workoutTemplateId: null });
    const { id } = api.addSessionExercise(session.id, press.id);
    for (let set = 0; set < 12; set++) {
      api.recordSetLog(id, { setType: "working", ...measured("reps", { amount: 8 }), loadKg: kg(60), rir: 2 });
    }
    api.finishSession(session.id);
    return session.id;
  };
  const lastWeek = perform(WEDNESDAY - 7 * DAY);
  const thisWeek = perform(WEDNESDAY);
  return { api, press, lastWeek, thisWeek };
};

describe("the training record", () => {
  it("judges a Custom Exercise's sets the same after it is deleted, in the Session Report and the Weekly Review", () => {
    const { api, press, thisWeek } = setup();
    const before = { report: api.getSessionInsights(thisWeek), review: api.getWeeklyReview() };
    expect(before.report?.filter(({ subject }) => subject === "chest")).toEqual([]);

    api.deleteCustomExercise(press.id);

    expect({ report: api.getSessionInsights(thisWeek), review: api.getWeeklyReview() }).toEqual(before);
    expect(api.getTrainingRecord().exerciseOf(press.id)).toMatchObject({ name: "Belt Press", primaryMuscles: ["chest"] });
    expect(api.listExercises().map((e) => e.id)).not.toContain(press.id);
  });

  it("holds the Sessions of the range asked for, and knows no Exercise that never was", () => {
    const { api, lastWeek, thisWeek } = setup();
    expect(api.getTrainingRecord().sessions.map((s) => s.id)).toEqual([thisWeek, lastWeek]);
    expect(api.getTrainingRecord({ from: WEDNESDAY - DAY }).sessions.map((s) => s.id)).toEqual([thisWeek]);
    expect(api.getTrainingRecord().exerciseOf("nope")).toBeNull();
  });

  it("is there without targets, which the Insights on a Session need", () => {
    const { api, thisWeek } = setup({ goal: false });
    expect(api.getTrainingRecord()).toMatchObject({ targets: null, firstWeekday: 0 });
    expect(api.getSessionInsights(thisWeek)).toBeNull();
    const chosen = setup();
    expect(() => chosen.api.getSessionInsights("nope")).toThrow(RangeError);
  });
});
