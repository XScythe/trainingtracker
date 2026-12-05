import { check, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { PlatePair } from "../domain/gym-profile";
import type { LoadType, MovementPattern } from "../domain/exercise-enrichment";
import type { ExerciseMetadata } from "../domain/exercise-metadata";
import { sql } from "drizzle-orm";

export const settings = sqliteTable(
  "settings",
  {
    id: integer("id").primaryKey(),
    weightUnit: text("weight_unit", { enum: ["kg", "lb"] }),
  },
  (t) => [check("settings_singleton", sql`${t.id} = 1`)],
);

export const gymProfiles = sqliteTable(
  "gym_profiles",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    equipment: text("equipment", { mode: "json" }).$type<string[]>().notNull(),
    barbellKg: real("barbell_kg").notNull(),
    plates: text("plates", { mode: "json" }).$type<PlatePair[]>().notNull(),
    dumbbellIncrementKg: real("dumbbell_increment_kg").notNull(),
    dumbbellMaxKg: real("dumbbell_max_kg").notNull(),
    machineStackStepKg: real("machine_stack_step_kg").notNull(),
    machineStackMaxKg: real("machine_stack_max_kg").notNull(),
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
});

/** A user's corrections to a bundled Exercise: only the fields that differ from the bundled data. */
export const exerciseOverrides = sqliteTable("exercise_overrides", {
  exerciseId: text("exercise_id").primaryKey(),
  metadata: text("metadata", { mode: "json" }).$type<Partial<ExerciseMetadata>>().notNull(),
});
