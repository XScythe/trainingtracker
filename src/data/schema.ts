import { check, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { PlatePair } from "../domain/gym-profile";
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
