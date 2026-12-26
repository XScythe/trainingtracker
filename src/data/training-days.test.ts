import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDataApi } from "./api";
import { createTestAppDataApi, migrateToLatest, openTestDatabase } from "./testing";

const MON = "2026-12-28";
const TUE = "2026-12-29";
const WED = "2026-12-30";
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
const MON_WED_FRI = { weekdays: [0, 2, 4], time: 18 * 60 };

/** Upper A and Lower A in turn, trained on Mondays, Wednesdays and Fridays at 18:00; it is Monday noon. */
const setup = () => {
  const api = createTestAppDataApi();
  const program = api.createProgram({ name: "Synthetic", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  const lower = api.addWorkoutTemplate(program.id, "Lower A");
  api.setTrainingDays(program.id, MON_WED_FRI);
  const perform = (workoutTemplateId: string | null) => {
    const { id } = api.startSession({ workoutTemplateId });
    api.finishSession(id);
    return id;
  };
  const planned = () => {
    const plan = api.getPlannedNextUp();
    return plan && `${plan.workoutTemplate.name} ${plan.day}`;
  };
  return { api, program, upper, lower, perform, planned };
};

beforeEach(() => {
  vi.useFakeTimers({ now: at(28, 12) });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the day of the Next Up", () => {
  it("is not known without Training Days, a Workout Template or an active Program", () => {
    const { api, program, upper, lower, planned } = setup();
    api.setTrainingDays(program.id, null);
    expect(api.getTrainingDays(program.id)).toBeNull();
    expect(planned()).toBeNull();
    api.setTrainingDays(program.id, MON_WED_FRI);
    api.setActiveProgram(null);
    expect(planned()).toBeNull();
    api.setActiveProgram(program.id);
    api.deleteWorkoutTemplate(upper.id);
    api.deleteWorkoutTemplate(lower.id);
    expect(planned()).toBeNull();
  });

  it("stays today until midnight, and is then the next one", () => {
    const { planned } = setup();
    vi.setSystemTime(at(28, 23, 59));
    expect(planned()).toBe(`Upper A ${MON}`);
    vi.setSystemTime(at(29, 0));
    expect(planned()).toBe(`Upper A ${WED}`);
  });

  it("is the next Training Day once a Session was done today, following a Workout Template or not", () => {
    const { api, upper, perform, planned } = setup();
    const freestyle = perform(null);
    expect(planned()).toBe(`Upper A ${WED}`);
    api.deleteSession(freestyle);
    expect(planned()).toBe(`Upper A ${MON}`);
    perform(upper.id);
    expect(planned()).toBe(`Lower A ${WED}`);
  });

  it("is not said while a Session is unfinished", () => {
    const { api, planned } = setup();
    const { id } = api.startSession();
    expect(planned()).toBeNull();
    api.discardSession(id);
    expect(planned()).toBe(`Upper A ${MON}`);
  });

  it("counts a Session done late yesterday as yesterday's", () => {
    const { upper, perform, planned } = setup();
    vi.setSystemTime(at(29, 23, 59));
    perform(upper.id);
    vi.setSystemTime(at(30, 0, 1));
    expect(planned()).toBe(`Lower A ${WED}`);
  });
});

describe("a push-back", () => {
  it("moves the Next Up alone, and can be taken back", () => {
    const { api, upper, perform, planned } = setup();
    api.pushBack(upper.id, TUE);
    expect(api.getPlannedNextUp()).toMatchObject({ day: TUE, usualDay: MON });
    api.pushBack(upper.id, null);
    expect(planned()).toBe(`Upper A ${MON}`);
    api.pushBack(upper.id, TUE);
    vi.setSystemTime(at(29, 18));
    perform(upper.id);
    expect(planned()).toBe(`Lower A ${WED}`);
  });

  it("puts no second workout on the Training Day it reaches", () => {
    const { api, upper, perform, planned } = setup();
    api.pushBack(upper.id, WED);
    vi.setSystemTime(at(30, 18));
    expect(planned()).toBe(`Upper A ${WED}`);
    perform(upper.id);
    expect(planned()).toBe("Lower A 2027-01-01");
  });

  it("ends with its workout, done early, and holds when that is discarded", () => {
    const { api, upper, lower, perform, planned } = setup();
    api.pushBack(upper.id, "2027-01-05");
    api.discardSession(api.startSession({ workoutTemplateId: upper.id }).id);
    expect(planned()).toBe("Upper A 2027-01-05");
    perform(upper.id);
    vi.setSystemTime(at(30, 12));
    perform(lower.id);
    expect(planned()).toBe("Upper A 2027-01-01");
  });

  it("ends with other weekdays, not with another time of day", () => {
    const { api, program, upper, planned } = setup();
    api.pushBack(upper.id, TUE);
    api.setTrainingDays(program.id, { ...MON_WED_FRI, time: 7 * 60 });
    expect(planned()).toBe(`Upper A ${TUE}`);
    api.setTrainingDays(program.id, { ...MON_WED_FRI, weekdays: [3] });
    expect(planned()).toBe("Upper A 2026-12-31");
  });

  it("is refused for what is no day", () => {
    const { api, upper } = setup();
    expect(() => api.pushBack(upper.id, "2026-02-30")).toThrow("not a day");
    expect(() => api.pushBack("gone", TUE)).toThrow("no Workout Template");
  });

  it("is not copied with its Workout Template, though a Program's copy keeps the Training Days", () => {
    const { api, program, upper, planned } = setup();
    api.pushBack(upper.id, TUE);
    const twin = api.duplicateWorkoutTemplate(upper.id);
    api.deleteWorkoutTemplate(upper.id);
    expect(planned()).toBe(`Upper A ${MON}`);
    api.pushBack(twin.id, TUE);
    const copy = api.duplicateProgram(program.id);
    expect(api.getTrainingDays(copy.id)).toEqual(MON_WED_FRI);
    api.setActiveProgram(copy.id);
    expect(planned()).toBe(`Upper A ${MON}`);
  });
});

describe("what is saved", () => {
  it("refuses Training Days and a Reminder that are none", () => {
    const { api, program } = setup();
    expect(() => api.setTrainingDays(program.id, { weekdays: [], time: 0 })).toThrow("invalid Training Days");
    expect(() => api.setTrainingDays("gone", MON_WED_FRI)).toThrow("no Program");
    expect(() => api.setReminder("5h" as "1h")).toThrow("unknown Reminder");
    expect(api.getTrainingDays(program.id)).toEqual(MON_WED_FRI);
  });

  it("reminds an hour before until told otherwise", () => {
    const { api } = setup();
    expect(api.getReminder()).toBe("1h");
    api.setReminder("off");
    expect(api.getReminder()).toBe("off");
  });

  it("leaves a Program from before without Training Days", () => {
    const db = openTestDatabase({ version: 17 });
    db.run(sql`INSERT INTO settings (id, weight_unit) VALUES (1, 'lb')`);
    db.run(sql`INSERT INTO programs (id, name, goal_profile, active) VALUES ('p', 'Synthetic', 'Strength', 1)`);
    db.run(sql`INSERT INTO workout_templates (id, program_id, name, position) VALUES ('t', 'p', 'Upper A', 0)`);
    migrateToLatest(db);
    const api = createAppDataApi(db);
    expect(api.getWeightUnit()).toBe("lb");
    expect(api.getNextUp()).toMatchObject({ program: { name: "Synthetic" }, workoutTemplate: { name: "Upper A" } });
    expect(api.getTrainingDays("p")).toBeNull();
    expect(api.getPlannedNextUp()).toBeNull();
    expect(api.getReminder()).toBe("1h");
    api.setTrainingDays("p", MON_WED_FRI);
    expect(api.getPlannedNextUp()).toMatchObject({ workoutTemplate: { id: "t" }, day: MON });
  });
});
