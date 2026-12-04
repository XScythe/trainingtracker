import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const settings = sqliteTable(
  "settings",
  {
    id: integer("id").primaryKey(),
    weightUnit: text("weight_unit", { enum: ["kg", "lb"] }),
  },
  (t) => [check("settings_singleton", sql`${t.id} = 1`)],
);
