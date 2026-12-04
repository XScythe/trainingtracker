import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { isWeightUnit, type WeightUnit } from "../domain/units";
import {
  filterExercises,
  libraryFilterOptions,
  type LibraryExercise,
  type LibraryFilter,
} from "../domain/exercise-library";
import bundledExercises from "../../assets/free-exercise-db/exercises.json";
import enrichments from "../../assets/exercise-enrichment.json";
import type { ExerciseEnrichment } from "../domain/exercise-enrichment";
import * as schema from "./schema";

export type AppDatabase = BaseSQLiteDatabase<"sync", unknown, typeof schema>;

export interface Exercise extends LibraryExercise, ExerciseEnrichment {
  level: string | null;
  category: string;
}

export interface AppDataApi {
  listExercises(filter?: LibraryFilter): Exercise[];
  getExercise(id: string): Exercise | null;
  getExerciseImages(id: string): number[];
  getExerciseFilterOptions(): { muscles: string[]; equipment: string[] };
  getWeightUnit(): WeightUnit | null;
  setWeightUnit(unit: WeightUnit): void;
}

export function createAppDataApi(
  db: AppDatabase, exercises: Exercise[] = bundledExercises.map(
    (e) => ({ ...e, ...(enrichments as Record<string, ExerciseEnrichment>)[e.id] }) as Exercise,
  ),
  images: Record<string, number[]> = {},
): AppDataApi {
  const options = libraryFilterOptions(exercises);
  return {
    listExercises: (filter = {}) => filterExercises(exercises, filter),
    getExercise: (id) => exercises.find((e) => e.id === id) ?? null,
    getExerciseImages: (id) => images[id] ?? [],
    getExerciseFilterOptions: () => options,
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
