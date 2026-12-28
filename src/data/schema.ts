import { check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { RestReason } from "../domain/adaptive-rest";
import type { PlatePair } from "../domain/gym-profile";
import type { LoadType, MovementPattern } from "../domain/exercise-enrichment";
import type { ExerciseMetadata } from "../domain/exercise-metadata";
import type { TrainingExperience } from "../domain/goal-profile-targets";
import type { GoalProfile } from "../domain/program";
import type { Measure, SetPrescription } from "../domain/set-prescription";
import type { Intensity } from "../domain/cardio-log";
import type { SessionEffort } from "../domain/plan-advice";
import type { Side, SetType } from "../domain/set-log";
import type { ImportSource } from "../domain/import-source";
import type { Day, FirstWeekday, Reminder } from "../domain/training-days";
import type { Kg, Km } from "../domain/units";
import { sql } from "drizzle-orm";

/** A Session Exercise is still to be performed, was skipped, or was swapped for another Exercise. */
export type SessionExerciseStatus = "active" | "skipped" | "swapped";

export const settings = sqliteTable(
  "settings",
  {
    id: integer("id").primaryKey(),
    weightUnit: text("weight_unit", { enum: ["kg", "lb"] }),
    /** The Rest Timer's rest for an Exercise without a Set Prescription, in seconds; null until changed. */
    defaultRestSeconds: integer("default_rest_seconds"),
    /** Whether the Rest Timer adapts the prescribed rest to the set just logged; null until changed, as the two below. */
    adaptRest: integer("adapt_rest", { mode: "boolean" }),
    /** How the end of a rest is announced. */
    restVibration: integer("rest_vibration", { mode: "boolean" }),
    restSound: integer("rest_sound", { mode: "boolean" }),
    /** The user's Goal Profile; null until chosen at onboarding. A Program keeps its own. */
    goalProfile: text("goal_profile").$type<GoalProfile>(),
    /** The user's Training Experience; null until chosen at onboarding. */
    trainingExperience: text("training_experience").$type<TrainingExperience>(),
    /** How long before a Planned Day's time its Reminder comes, or "off"; null until changed. */
    reminder: text("reminder").$type<Reminder>(),
    /** The weekday a week begins with, Monday 0 or Sunday 6; null until changed, which is Monday. */
    firstWeekday: integer("first_weekday").$type<FirstWeekday>(),
  },
  (t) => [check("settings_singleton", sql`${t.id} = 1`)],
);

export const gymProfiles = sqliteTable(
  "gym_profiles",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    equipment: text("equipment", { mode: "json" }).$type<string[]>().notNull(),
    barbellKg: real("barbell_kg").$type<Kg>().notNull(),
    plates: text("plates", { mode: "json" }).$type<PlatePair[]>().notNull(),
    dumbbellIncrementKg: real("dumbbell_increment_kg").$type<Kg>().notNull(),
    dumbbellMaxKg: real("dumbbell_max_kg").$type<Kg>().notNull(),
    machineStackStepKg: real("machine_stack_step_kg").$type<Kg>().notNull(),
    machineStackMaxKg: real("machine_stack_max_kg").$type<Kg>().notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    uniqueIndex("gym_profiles_one_active")
      .on(t.active)
      .where(sql`${t.active} = 1`),
  ],
);

export const excludedExercises = sqliteTable("excluded_exercises", {
  exerciseId: text("exercise_id").primaryKey(),
});

export const favoriteExercises = sqliteTable("favorite_exercises", {
  exerciseId: text("exercise_id").primaryKey(),
});

export const customExercises = sqliteTable("custom_exercises", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  movementPattern: text("movement_pattern").$type<MovementPattern>().notNull(),
  primaryMuscles: text("primary_muscles", { mode: "json" }).$type<string[]>().notNull(),
  secondaryMuscles: text("secondary_muscles", { mode: "json" }).$type<string[]>().notNull(),
  equipment: text("equipment"),
  /** Gym Profile Equipment tags it needs; any one required bar satisfies its bar. */
  requiredEquipment: text("required_equipment", { mode: "json" }).$type<string[]>().notNull(),
  loadType: text("load_type").$type<LoadType>().notNull(),
  unilateral: integer("unilateral", { mode: "boolean" }).notNull(),
  notes: text("notes").notNull().default(""),
  photoUri: text("photo_uri"),
  /** Deleted by the user. The row stays for the Sessions it was done in, which read its name and what it is from here. */
  deleted: integer("deleted", { mode: "boolean" }).notNull().default(false),
});

/** A user's corrections to a bundled Exercise: only the fields that differ from the bundled data. */
export const exerciseOverrides = sqliteTable("exercise_overrides", {
  exerciseId: text("exercise_id").primaryKey(),
  metadata: text("metadata", { mode: "json" }).$type<Partial<ExerciseMetadata>>().notNull(),
});

export const programs = sqliteTable(
  "programs",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    goalProfile: text("goal_profile").$type<GoalProfile>().notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(false),
    /** Its Training Days: the weekdays, Monday 0, and the time of day in minutes after midnight. Both null without any. */
    trainingWeekdays: text("training_weekdays", { mode: "json" }).$type<number[]>(),
    trainingTime: integer("training_time"),
  },
  (t) => [
    uniqueIndex("programs_one_active")
      .on(t.active)
      .where(sql`${t.active} = 1`),
  ],
);

export const workoutTemplates = sqliteTable(
  "workout_templates",
  {
    id: text("id").primaryKey(),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Order within the Program's rotation, ascending. */
    position: integer("position").notNull(),
    /** The calendar day it was pushed back to, "2026-12-29", until it is done or the Training Days change; null for the usual day. */
    pushedBackTo: text("pushed_back_to").$type<Day>(),
    /** How long the user expects it to take; null to go by its sets. */
    expectedMinutes: integer("expected_minutes"),
  },
  (t) => [index("workout_templates_program").on(t.programId, t.position)],
);

/** An Exercise Slot: one Exercise with its Set Prescription, at a position in a Workout Template. */
export const exerciseSlots = sqliteTable(
  "exercise_slots",
  {
    id: text("id").primaryKey(),
    workoutTemplateId: text("workout_template_id")
      .notNull()
      .references(() => workoutTemplates.id, { onDelete: "cascade" }),
    /** Order within the Workout Template, ascending. */
    position: integer("position").notNull(),
    /** A bundled or Custom Exercise; bundled Exercises are not rows, so there is no foreign key. */
    exerciseId: text("exercise_id").notNull(),
    sets: integer("sets").notNull(),
    /**
     * The Load Type the Set Prescription was written for, which decides what `targetMin` and `targetMax`
     * count and what `loadKg` means. The Exercise's Load Type can change later; reads follow it.
     */
    prescribedFor: text("prescribed_for").$type<LoadType>().notNull(),
    targetMin: real("target_min").notNull(),
    targetMax: real("target_max").notNull(),
    rir: integer("rir"),
    restSeconds: integer("rest_seconds").notNull(),
    loadKg: real("load_kg").$type<Kg>(),
    /**
     * The Superset this slot is in, shared with its adjacent neighbours in it; null for a single slot.
     * Only ids, not rows: a Superset is nothing more than its slots.
     */
    supersetId: text("superset_id"),
  },
  (t) => [index("exercise_slots_template").on(t.workoutTemplateId, t.position)],
);

/**
 * A Session records what was performed. It refers to the Workout Template it followed by id only,
 * without a foreign key, so editing or deleting the template or its Program never rewrites it.
 */
export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    /** The Workout Template it followed; null for a freestyle Session. */
    workoutTemplateId: text("workout_template_id"),
    /** The Workout Template's name when the Session started, or "Freestyle". */
    title: text("title").notNull().default(""),
    /** Epoch milliseconds. */
    startedAt: integer("started_at").notNull(),
    /**
     * An imported Session's start time as its Import Source wrote it, without a time zone: with the title, what
     * recognises it when it is imported again. Null for a Session recorded in the app.
     */
    sourceStartedAt: text("source_started_at"),
    /** Epoch milliseconds; null while the Session is unfinished. */
    endedAt: integer("ended_at"),
    /** Epoch milliseconds when the running Rest Timer's rest ends (or ended); null when it is idle. */
    restEndsAt: integer("rest_ends_at"),
    /** Epoch milliseconds when that rest started; null when idle, and for a rest from before this was recorded. */
    restStartedAt: integer("rest_started_at"),
    /** Why that rest is not the prescribed one; null when it is. */
    restReason: text("rest_reason").$type<RestReason>(),
    /** Epoch milliseconds when that rest was paused; null while it is not. */
    restPausedAt: integer("rest_paused_at"),
    /** The Session Effort the user gave once it was finished; null while not answered. */
    effort: integer("effort").$type<SessionEffort>(),
    /** How long the user expects it to take, from its Workout Template or chosen while it runs; null to go by its sets. */
    expectedMinutes: integer("expected_minutes"),
  },
  (t) => [
    index("sessions_started_at").on(t.startedAt),
    // At most one unfinished Session: every unfinished row has the same value here.
    uniqueIndex("sessions_one_unfinished")
      .on(sql`(${t.endedAt} IS NULL)`)
      .where(sql`${t.endedAt} IS NULL`),
  ],
);

/**
 * One Exercise performed in a Session, in order. A Session started from a Workout Template copies its
 * Exercise Slots here, Set Prescription and Superset included, so editing the template never changes it.
 */
export const sessionExercises = sqliteTable(
  "session_exercises",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    /** Order within the Session, ascending. */
    position: integer("position").notNull(),
    /** A bundled or Custom Exercise; bundled Exercises are not rows, so there is no foreign key. */
    exerciseId: text("exercise_id").notNull(),
    /** The Exercise's Load Type when it was added, which decides what its Set Logs count. */
    loadType: text("load_type").$type<LoadType>().notNull(),
    /**
     * Whether the Exercise was unilateral when it was added, which decides whether its Set Logs have a side. Null for a
     * Session Exercise from before this was recorded: it follows the Exercise as it is now until a set is recorded.
     */
    unilateral: integer("unilateral", { mode: "boolean" }),
    /** The Superset it is in, copied from the Workout Template; null for a single Exercise. */
    supersetId: text("superset_id"),
    /**
     * Whether it is still to be performed. Skipping or swapping an Exercise away keeps its row, and its Set Logs,
     * so the Session records what was planned and what happened instead.
     */
    status: text("status").$type<SessionExerciseStatus>().notNull().default("active"),
    /**
     * The Exercise Slot it was copied from, by id only like the Session's Workout Template; null for an Exercise added
     * freestyle. A swap that also updates the Workout Template rewrites that slot, if it still exists.
     */
    exerciseSlotId: text("exercise_slot_id"),
    /** The Exercise Slot's Set Prescription when the Session started; null for an Exercise added freestyle. */
    prescription: text("prescription", { mode: "json" }).$type<SetPrescription>(),
  },
  (t) => [index("session_exercises_session").on(t.sessionId, t.position)],
);

/** One performed set, saved the moment it is recorded. */
export const setLogs = sqliteTable(
  "set_logs",
  {
    id: text("id").primaryKey(),
    sessionExerciseId: text("session_exercise_id")
      .notNull()
      .references(() => sessionExercises.id, { onDelete: "cascade" }),
    /** Order within the Session Exercise, ascending. */
    position: integer("position").notNull(),
    setType: text("set_type").$type<SetType>().notNull(),
    /** What `amount` counts: reps, seconds or km. */
    measure: text("measure").$type<Measure>().notNull(),
    amount: real("amount").notNull(),
    /** External load, added load or assistance in kg, by Load Type; null when none was used. */
    loadKg: real("load_kg").$type<Kg>(),
    rir: integer("rir"),
    /** The side of a unilateral Exercise's set, with its own amount and load; null for any other. */
    side: text("side").$type<Side>(),
    /** What the user noted about the set; null when nothing. */
    note: text("note"),
    /**
     * An imported log's row among its Session's rows in the export, from 0, and the export's Superset id: the order and
     * grouping as written, which `position` and the Session Exercises do not hold. Both null for a log recorded in the app.
     */
    sourceOrdinal: integer("source_ordinal"),
    sourceSupersetId: text("source_superset_id"),
    /** Epoch milliseconds. */
    recordedAt: integer("recorded_at").notNull(),
  },
  (t) => [index("set_logs_session_exercise").on(t.sessionExerciseId, t.position)],
);

/** A cardio Exercise performed in a Session: duration, optional distance and intensity. */
export const cardioLogs = sqliteTable(
  "cardio_logs",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    /** Order within the Session, ascending. */
    position: integer("position").notNull(),
    /** A bundled or Custom cardio Exercise; bundled Exercises are not rows, so there is no foreign key. */
    exerciseId: text("exercise_id").notNull(),
    durationSeconds: integer("duration_seconds").notNull(),
    /** In km; null when no distance was recorded. */
    distanceKm: real("distance_km").$type<Km>(),
    intensity: text("intensity").$type<Intensity>().notNull(),
    /** As on `setLogs`. */
    sourceOrdinal: integer("source_ordinal"),
    sourceSupersetId: text("source_superset_id"),
    /** Epoch milliseconds. */
    recordedAt: integer("recorded_at").notNull(),
  },
  (t) => [index("cardio_logs_session").on(t.sessionId, t.position)],
);

/** An Exercise Mapping: what an Import Source's exercise name means, so later imports match it automatically. */
export const exerciseMappings = sqliteTable(
  "exercise_mappings",
  {
    source: text("source").$type<ImportSource>().notNull(),
    /** The exercise name as the Import Source writes it. */
    name: text("name").notNull(),
    /** A bundled or Custom Exercise; bundled Exercises are not rows, so there is no foreign key. */
    exerciseId: text("exercise_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.source, t.name] })],
);

/** One recorded body weight measurement. */
export const weighIns = sqliteTable(
  "weigh_ins",
  {
    id: text("id").primaryKey(),
    weightKg: real("weight_kg").$type<Kg>().notNull(),
    /** Epoch milliseconds: the date and time of the measurement. */
    recordedAt: integer("recorded_at").notNull(),
  },
  (t) => [index("weigh_ins_recorded_at").on(t.recordedAt)],
);
