import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { isWeightUnit, type WeightUnit } from "../domain/units";
import * as schema from "./schema";

export type AppDatabase = BaseSQLiteDatabase<"sync", unknown, typeof schema>;

export interface AppDataApi {
  getWeightUnit(): WeightUnit | null;
  setWeightUnit(unit: WeightUnit): void;
}

export function createAppDataApi(db: AppDatabase): AppDataApi {
  return {
    getWeightUnit() {
      const row = db.select().from(schema.settings).get();
      return isWeightUnit(row?.weightUnit) ? row.weightUnit : null;
    },
    setWeightUnit(unit) {
      db.insert(schema.settings)
        .values({ id: 1, weightUnit: unit })
        .onConflictDoUpdate({ target: schema.settings.id, set: { weightUnit: unit } })
        .run();
    },
  };
}
