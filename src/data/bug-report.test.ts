import { readMigrationFiles } from "drizzle-orm/migrator";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { captureError, formatAppState, redactAppState, type CapturedError } from "../domain/bug-report";
import { presetSettings } from "../domain/gym-profile";
import { createAppDataApi, type BundledExercise } from "./api";
import { openTestDatabase } from "./testing";

const migrations = readMigrationFiles({ migrationsFolder: path.join(__dirname, "..", "..", "drizzle") }).length;

const bundled: BundledExercise = {
  id: "Wombat_Row",
  name: "Wombat Row",
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles: ["lats"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "horizontal pull",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
};

const custom = {
  name: "Pangolin Press",
  movementPattern: "horizontal push" as const,
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  equipment: "barbell",
  requiredEquipment: [],
  loadType: "external" as const,
  unilateral: false,
  notes: "left elbow aches\nsleep was poor",
  photoUri: "file:///photos/ibex.jpg",
};

/** A synthetic database in which every value a user can enter is one the redacted state must not hold. */
function personalDatabase() {
  const api = createAppDataApi(openTestDatabase(), [bundled]);
  api.setWeightUnit("kg");
  api.createGymProfile({ ...presetSettings("commercial"), name: "Zebra Basement" });
  const program = api.createProgram({ name: "Quokka Block", goalProfile: "Strength" });
  const template = api.addWorkoutTemplate(program.id, "Narwhal Day");
  const press = api.createCustomExercise(custom);
  api.addExerciseSlot(template.id, press.id);
  const row = api.getExercise(bundled.id)!;
  api.updateExercise(row.id, { ...row, name: "Okapi Pull", notes: "shoulder niggle" });
  api.excludeExercise(row.id);
  const session = api.startSession({ workoutTemplateId: template.id });
  api.recordSetLog(session.exercises[0].id, { setType: "working", amount: 13, loadKg: 137.5, rir: 2 });
  return { api, press, session };
}

describe("the redacted app state of a database full of personal values", () => {
  const { api, press, session } = personalDatabase();
  const started = new Date(session.startedAt);
  const messages = [
    `no Exercise ${bundled.id}`,
    `Pangolin Press and Okapi Pull at Zebra Basement`,
    `Quokka Block / Narwhal Day: left elbow aches, then sleep was poor; shoulder niggle`,
    `cannot load file:///photos/ibex.jpg for "${press.name}"`,
    `Session ${session.id} started ${started.toString()} (${started.toISOString()}, ${session.startedAt})`,
    `137.5 kg x 13 at 82.35 kg body weight`,
    `Failed query: insert into "custom_exercises" values (?)\nparams: Pangolin Press,137.5,left elbow aches`,
    `wombat row is also Wombat Row`,
  ];
  let errors: CapturedError[] = [];
  for (const message of messages) errors = captureError(errors, new RangeError(message));
  const state = redactAppState({
    ...api.getBugReportFacts(),
    appVersion: "0.1.0",
    build: "7",
    platform: "android",
    osVersion: "35",
    route: { segments: ["sessions", "[id]"], paramNames: ["id"] },
    errors,
  });
  const text = formatAppState(state);

  it.each([
    "Zebra",
    "Basement",
    "Quokka",
    "Narwhal",
    "Pangolin",
    "Okapi",
    "Wombat",
    "elbow",
    "sleep",
    "niggle",
    "ibex",
    "137",
    "82.35",
    "13 at",
    String(started.getFullYear()),
    started.toString().split(" ")[0],
    started.toString().split(" ")[1],
    String(session.startedAt),
    session.id,
    press.id,
  ])("holds no %j", (value) => {
    expect(JSON.stringify(state).toLowerCase()).not.toContain(value.toLowerCase());
    expect(text.toLowerCase()).not.toContain(value.toLowerCase());
  });

  it("holds the versions, the route, the row counts, the Session in progress and the errors", () => {
    expect(state).toMatchObject({
      appVersion: "0.1.0",
      build: "7",
      schemaVersion: migrations,
      route: "/sessions/<id>",
      sessionInProgress: true,
      platform: "android",
      osVersion: "35",
      rowCounts: {
        cardio_logs: 0,
        custom_exercises: 1,
        excluded_exercises: 1,
        exercise_overrides: 1,
        exercise_slots: 1,
        gym_profiles: 1,
        programs: 1,
        session_exercises: 1,
        sessions: 1,
        set_logs: 1,
        settings: 1,
        workout_templates: 1,
      },
    });
    expect(state.errors).toHaveLength(messages.length);
    expect(text).toContain("- RangeError: no Exercise <text>");
    expect(text).toContain("- custom_exercises: 1");
  });

  it("says no Session is in progress once it is finished", () => {
    const done = personalDatabase();
    done.api.finishSession(done.session.id);
    expect(done.api.getBugReportFacts().sessionInProgress).toBe(false);
  });
});
