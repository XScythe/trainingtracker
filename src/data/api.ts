import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { isWeightUnit, type WeightUnit } from "../domain/units";
import { filterExercises, libraryFilterOptions, type LibraryExercise, type LibraryFilter } from "../domain/exercise-library";
import bundledExercises from "../../assets/free-exercise-db/exercises.json";
import { alternativesFor, type Alternatives } from "../domain/alternatives";
import { supportsExercise, type GymProfile, type GymProfileSettings } from "../domain/gym-profile";
import enrichments from "../../assets/exercise-enrichment.json";
import type { ExerciseEnrichment } from "../domain/exercise-enrichment";
import { asc, eq } from "drizzle-orm";
import * as schema from "./schema";

export type AppDatabase = BaseSQLiteDatabase<"sync", unknown, typeof schema>;

export interface Exercise extends LibraryExercise, ExerciseEnrichment {
  level: string | null;
  category: string;
}

export interface AppDataApi {
  /** With `activeGymProfileOnly`, hides Exercises the active Gym Profile cannot support. */
  listExercises(filter?: LibraryFilter & { activeGymProfileOnly?: boolean }): Exercise[];
  getExercise(id: string): Exercise | null;
  getExerciseImages(id: string): number[];
  /** Same Pattern and Same Muscles Alternatives supported by the active Gym Profile (all when none is active). */
  getAlternatives(id: string): Alternatives<Exercise>;
  getExerciseFilterOptions(): { muscles: string[]; equipment: string[] };
  getWeightUnit(): WeightUnit | null;
  setWeightUnit(unit: WeightUnit): void;
  listGymProfiles(): GymProfile[];
  getActiveGymProfile(): GymProfile | null;
  /** The first Gym Profile created becomes active. */
  createGymProfile(settings: GymProfileSettings): GymProfile;
  updateGymProfile(id: number, settings: GymProfileSettings): void;
  duplicateGymProfile(id: number): GymProfile;
  /** The last Gym Profile cannot be deleted; deleting the active one activates another. */
  deleteGymProfile(id: number): void;
  setActiveGymProfile(id: number): void;
}

function toGymProfile(row: typeof schema.gymProfiles.$inferSelect): GymProfile {
  return {
    id: row.id,
    name: row.name,
    equipment: row.equipment,
    barbellKg: row.barbellKg,
    plates: row.plates,
    dumbbellIncrementKg: row.dumbbellIncrementKg,
    dumbbellMaxKg: row.dumbbellMaxKg,
    machineStackStepKg: row.machineStackStepKg,
    machineStackMaxKg: row.machineStackMaxKg,
    active: row.active,
  };
}

function profileValues({
  name,
  equipment,
  barbellKg,
  plates,
  dumbbellIncrementKg,
  dumbbellMaxKg,
  machineStackStepKg,
  machineStackMaxKg,
}: GymProfileSettings) {
  return { name, equipment, barbellKg, plates, dumbbellIncrementKg, dumbbellMaxKg, machineStackStepKg, machineStackMaxKg };
}

export function createAppDataApi(
  db: AppDatabase,
  exercises: Exercise[] = bundledExercises.map((e) => ({ ...e, ...(enrichments as Record<string, ExerciseEnrichment>)[e.id] }) as Exercise),
  images: Record<string, number[]> = {},
): AppDataApi {
  const options = libraryFilterOptions(exercises);
  const listGymProfiles = () => db.select().from(schema.gymProfiles).orderBy(asc(schema.gymProfiles.id)).all().map(toGymProfile);
  const getActiveGymProfile = () => listGymProfiles().find((p) => p.active) ?? null;
  const getGymProfile = (id: number) => {
    const profile = listGymProfiles().find((p) => p.id === id);
    if (!profile) throw new RangeError(`no Gym Profile ${id}`);
    return profile;
  };
  const setActiveGymProfile = (id: number) => {
    getGymProfile(id);
    db.transaction((tx) => {
      tx.update(schema.gymProfiles).set({ active: false }).run();
      tx.update(schema.gymProfiles).set({ active: true }).where(eq(schema.gymProfiles.id, id)).run();
    });
  };
  const createGymProfile = (settings: GymProfileSettings) => {
    const first = listGymProfiles().length === 0;
    const row = db
      .insert(schema.gymProfiles)
      .values({ ...profileValues(settings), active: first })
      .returning()
      .get();
    return toGymProfile(row);
  };
  return {
    listExercises({ activeGymProfileOnly, ...filter } = {}) {
      const matches = filterExercises(exercises, filter);
      const active = activeGymProfileOnly ? getActiveGymProfile() : null;
      return active ? matches.filter((e) => supportsExercise(active, e)) : matches;
    },
    listGymProfiles,
    getActiveGymProfile,
    createGymProfile,
    setActiveGymProfile,
    updateGymProfile(id, settings) {
      getGymProfile(id);
      db.update(schema.gymProfiles).set(profileValues(settings)).where(eq(schema.gymProfiles.id, id)).run();
    },
    duplicateGymProfile(id) {
      const source = getGymProfile(id);
      return createGymProfile({ ...source, name: `${source.name} copy` });
    },
    deleteGymProfile(id) {
      const all = listGymProfiles();
      const target = getGymProfile(id);
      if (all.length === 1) throw new RangeError("the last Gym Profile cannot be deleted");
      db.transaction((tx) => {
        tx.delete(schema.gymProfiles).where(eq(schema.gymProfiles.id, id)).run();
        if (target.active) {
          const replacement = all.find((p) => p.id !== id)!;
          tx.update(schema.gymProfiles).set({ active: true }).where(eq(schema.gymProfiles.id, replacement.id)).run();
        }
      });
    },
    getExercise: (id) => exercises.find((e) => e.id === id) ?? null,
    getAlternatives(id) {
      const exercise = exercises.find((e) => e.id === id);
      if (!exercise) return { samePattern: [], sameMuscles: [] };
      return alternativesFor(
        exercise,
        exercises,
        getActiveGymProfile() ?? { equipment: [...new Set(exercises.flatMap((e) => (e.equipment ? [e.equipment] : [])))] },
      );
    },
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
