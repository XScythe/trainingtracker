import { getTableColumns, getTableName, is } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { captureError, formatAppState, issueFor, redactAppState, type CapturedError } from "../domain/bug-report";
import { presetSettings } from "../domain/gym-profile";
import { createAppDataApi, type BundledExercise } from "./api";
import * as schema from "./schema";
import { openTestDatabase } from "./testing";
import { kg } from "../domain/units";

const migrations = readMigrationFiles({
  migrationsFolder: path.join(__dirname, "..", "..", "drizzle"),
}).length;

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
  api.recordSetLog(session.exercises[0].id, {
    setType: "working",
    measure: "reps",
    amount: 13,
    loadKg: kg(137.5),
    rir: 2,
    note: "schlecht geschlafen",
  });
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
    "geschlafen",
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
    expect(text).toContain("- RangeError: message withheld");
    expect(text).toContain("- RangeError: database query failed");
    expect(text).toContain("- custom_exercises: 1");
  });

  it("says no Session is in progress once it is finished", () => {
    const done = personalDatabase();
    done.api.finishSession(done.session.id);
    expect(done.api.getBugReportFacts().sessionInProgress).toBe(false);
  });
});

/**
 * Every text column of the database: whether the user can put their own words in it. A new column fails the test below
 * until it is classed here, and one the user writes is given a value in `personalValues`.
 */
const TEXT_COLUMNS: Record<string, "the user's" | "the app's"> = {
  "cardio_logs.exercise_id": "the user's",
  "cardio_logs.id": "the app's",
  "cardio_logs.intensity": "the app's",
  "cardio_logs.session_id": "the app's",
  "cardio_logs.source_superset_id": "the app's",
  "custom_exercises.equipment": "the user's",
  "custom_exercises.id": "the user's",
  "custom_exercises.load_type": "the app's",
  "custom_exercises.movement_pattern": "the app's",
  "custom_exercises.name": "the user's",
  "custom_exercises.notes": "the user's",
  "custom_exercises.photo_uri": "the user's",
  "custom_exercises.primary_muscles": "the user's",
  "custom_exercises.required_equipment": "the user's",
  "custom_exercises.secondary_muscles": "the user's",
  "excluded_exercises.exercise_id": "the user's",
  "exercise_mappings.exercise_id": "the user's",
  "exercise_mappings.name": "the user's",
  "exercise_mappings.source": "the app's",
  "exercise_overrides.exercise_id": "the user's",
  "exercise_overrides.metadata": "the user's",
  "exercise_slots.exercise_id": "the user's",
  "exercise_slots.id": "the app's",
  "exercise_slots.prescribed_for": "the app's",
  "exercise_slots.superset_id": "the app's",
  "exercise_slots.workout_template_id": "the app's",
  "favorite_exercises.exercise_id": "the user's",
  "gym_profiles.equipment": "the user's",
  "gym_profiles.name": "the user's",
  "gym_profiles.plates": "the user's",
  "programs.goal_profile": "the app's",
  "programs.id": "the app's",
  "programs.name": "the user's",
  "programs.training_weekdays": "the user's",
  "session_exercises.exercise_id": "the user's",
  "session_exercises.exercise_slot_id": "the app's",
  "session_exercises.id": "the app's",
  "session_exercises.load_type": "the app's",
  "session_exercises.prescription": "the user's",
  "session_exercises.session_id": "the app's",
  "session_exercises.status": "the app's",
  "session_exercises.superset_id": "the app's",
  "sessions.id": "the app's",
  "sessions.rest_reason": "the app's",
  "sessions.source_started_at": "the user's",
  "sessions.title": "the user's",
  "sessions.workout_template_id": "the app's",
  "set_logs.id": "the app's",
  "set_logs.note": "the user's",
  "set_logs.source_superset_id": "the app's",
  "set_logs.measure": "the app's",
  "set_logs.session_exercise_id": "the app's",
  "set_logs.set_type": "the app's",
  "set_logs.side": "the app's",
  "settings.goal_profile": "the app's",
  "settings.reminder": "the app's",
  "settings.training_experience": "the app's",
  "settings.weight_unit": "the app's",
  "weigh_ins.id": "the app's",
  "workout_templates.id": "the app's",
  "workout_templates.name": "the user's",
  "workout_templates.program_id": "the app's",
  "workout_templates.pushed_back_to": "the user's",
};

/** One value for each thing the user can enter, names also at their shortest and in other scripts. */
const personalValues: Record<string, string[]> = {
  "gym profile name": ["Q", "Zebra  Basement", "„Keller“", "地下室ジム", "Éclair Gym"],
  "gym profile equipment and plates": ["trap bar", "1.25"],
  "program name": ["Z", "Quokka Block", "«Fuerza»"],
  "workout template name": ["J", "Narwhal Day", "「胸の日」"],
  "session title": ["V", "Narwhal Day"],
  "custom exercise name": ["X", "Pangolin Press", 'Farmer\'s "Walk"'],
  "custom exercise muscles and equipment": ["chest", "barbell"],
  "overridden exercise name": ["K", "Okapi Pull"],
  "exercise mapping name": ["Armadillo Row", "Ibex Lunge (Left)"],
  note: ["w", "left elbow aches\nsleep was poor", "left   elbow aches", "schlecht geschlafen"],
  "photo uri": ["file:///photos/ibex.jpg", "ibex.jpg", "ibex", "file%3A%2F%2F%2Fphotos%2Fibex.jpg"],
  "deleted name": ["Armadillo Garage"],
  id: ["Wombat_Row", "3f2b8a10-9c4d-4e21-8f6a-1b2c3d4e5f60"],
  "load and reps": ["137.5", "137,5", "١٣٧٫٥", "１３７．５", "one hundred and thirty-seven", "13 x 8"],
  "session date": ["2026-12-08", "Tue Dec 08 2026", "martes, 8 de diciembre", "Dienstag, 8. Dezember", "2026年12月8日", "1796745600000"],
};

/** The ways a value can reach a message, or an error's other parts. */
const carriers: Record<string, (value: string) => unknown> = {
  bare: (value) => new Error(value),
  "after words": (value) => new RangeError(`no such thing as ${value}`),
  "in quotes": (value) => new Error(`"${value}" and '${value}' and „${value}“ and 『${value}』`),
  "in a property read": (value) => new TypeError(`Cannot read property '${value}' of undefined`),
  "in a call": (value) => new TypeError(`${value}.save is not a function`),
  "in query parameters": (value) => new Error(`Failed query: insert into t values (?)\nparams: ${value}`),
  "in a constraint": (value) => new Error(`UNIQUE constraint failed: ${value}`),
  "in JSON": (value) => new SyntaxError(`JSON Parse error: Unexpected ${JSON.stringify(value)}`),
  "as the error's name": (value) => Object.assign(new Error("boom"), { name: value }),
  "thrown as text": (value) => value,
  "thrown inside an object": (value) => ({ value }),
};

describe("the issue body, whatever personal value an error carries", () => {
  const { api } = personalDatabase();
  const facts = api.getBugReportFacts();

  /** The body as GitHub receives it, decoded from the link. */
  const bodyWith = (thrown: unknown) => {
    const appState = redactAppState({
      ...facts,
      appVersion: "0.1.0",
      build: "7",
      platform: "android",
      osVersion: "35",
      route: { segments: ["sessions", "[id]"], paramNames: ["id"] },
      errors: captureError([], thrown),
    });
    const { url } = issueFor({ description: "Stops", screenshot: false, appState });
    return new URL(url).searchParams.get("body");
  };

  it("classes every text column of the database", () => {
    const columns = Object.values(schema)
      .filter((value) => is(value, SQLiteTable))
      .flatMap((table) =>
        Object.values(getTableColumns(table))
          .filter((column) => column.getSQLType() === "text")
          .map((column) => `${getTableName(table)}.${column.name}`),
      );
    expect(columns.sort()).toEqual(Object.keys(TEXT_COLUMNS).sort());
  });

  describe.each(Object.entries(carriers))("carried %s", (_, carry) => {
    // What the body says when the value is one that could not be anyone's.
    const neutral = bodyWith(carry("\u0000"));

    it.each(Object.entries(personalValues))("is the same for any %s", (__, values) => {
      for (const value of values) expect(bodyWith(carry(value))).toBe(neutral);
    });
  });
});
