import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { isWeightUnit, type WeightUnit } from "../domain/units";
import { filterExercises, libraryFilterOptions, type LibraryExercise, type LibraryFilter } from "../domain/exercise-library";
import bundledExercises from "../../assets/free-exercise-db/exercises.json";
import { alternativesFor, type Alternatives } from "../domain/alternatives";
import type { GymProfile, GymProfileSettings } from "../domain/gym-profile";
import enrichments from "../../assets/exercise-enrichment.json";
import type { ExerciseEnrichment } from "../domain/exercise-enrichment";
import { asc, desc, eq, isNotNull, max, sql } from "drizzle-orm";
import { isGoalProfile, nextUp, type GoalProfile } from "../domain/program";
import {
  applyMetadata,
  categoriesOfRequirement,
  metadataChanges,
  metadataProblems,
  requiredEquipmentOf,
  requirementOf,
  supportsExercise,
  type ExerciseMetadata,
} from "../domain/exercise-metadata";
import * as schema from "./schema";

export type AppDatabase = BaseSQLiteDatabase<"sync", unknown, typeof schema>;

/** An Exercise as bundled with the app, before the user's edits. */
export interface BundledExercise extends LibraryExercise, ExerciseEnrichment {
  level: string | null;
  category: string;
}

export interface Exercise extends BundledExercise {
  /** A Custom Exercise, created by the user. */
  custom: boolean;
  /** A bundled Exercise whose metadata the user has corrected. */
  overridden: boolean;
  /** An Excluded Exercise is never offered as an Alternative. */
  excluded: boolean;
  /** Gym Profile Equipment tags it needs; any one required bar satisfies its bar. */
  requiredEquipment: string[];
  notes: string;
  photoUri: string | null;
}

export interface CustomExerciseInput extends ExerciseMetadata {
  photoUri: string | null;
}

export interface ProgramSettings {
  name: string;
  goalProfile: GoalProfile;
}

export interface Program extends ProgramSettings {
  id: string;
  /** At most one Program is active. */
  active: boolean;
}

export interface WorkoutTemplate {
  id: string;
  programId: string;
  name: string;
}

interface NextUp {
  program: Program;
  /** Null while the active Program has no Workout Templates. */
  workoutTemplate: WorkoutTemplate | null;
}

/** A bundled image (from `require`) or a photo on the device. */
type ExerciseImage = number | { uri: string };

export interface AppDataApi {
  /** With `activeGymProfileOnly`, hides Exercises the active Gym Profile cannot support. Lists only Excluded Exercises with `excluded`, else none of them; the Excluded Exercises to restore are all listed, whatever the Gym Profile. */
  listExercises(filter?: LibraryFilter & { activeGymProfileOnly?: boolean; excluded?: boolean }): Exercise[];
  getExercise(id: string): Exercise | null;
  getExerciseImages(id: string): ExerciseImage[];
  /** Same Pattern and Same Muscles Alternatives supported by the active Gym Profile (all when none is active), never Excluded Exercises. */
  getAlternatives(id: string): Alternatives<Exercise>;
  excludeExercise(id: string): void;
  restoreExercise(id: string): void;
  createCustomExercise(input: CustomExerciseInput): Exercise;
  /** Edits a Custom Exercise in place; stores edits to a bundled Exercise as overrides of its bundled data. */
  updateExercise(id: string, metadata: ExerciseMetadata): void;
  setExercisePhoto(id: string, photoUri: string | null): void;
  /** Restores a bundled Exercise's bundled data; a Custom Exercise has nothing to reset. */
  resetExercise(id: string): void;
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
  /** Programs in creation order. */
  listPrograms(): Program[];
  getProgram(id: string): Program | null;
  getActiveProgram(): Program | null;
  /** The first Program created becomes active. */
  createProgram(settings: ProgramSettings): Program;
  updateProgram(id: string, settings: ProgramSettings): void;
  /** Deletes its Workout Templates too; past Sessions keep their reference. Deleting the active Program leaves none active. */
  deleteProgram(id: string): void;
  /** Activates one Program, or none with `null`. */
  setActiveProgram(id: string | null): void;
  /** A Program's Workout Templates in rotation order. */
  listWorkoutTemplates(programId: string): WorkoutTemplate[];
  /** Appends a Workout Template to the end of the rotation. */
  addWorkoutTemplate(programId: string, name: string): WorkoutTemplate;
  renameWorkoutTemplate(id: string, name: string): void;
  /** `orderedIds` must hold each of the Program's Workout Templates exactly once. */
  reorderWorkoutTemplates(programId: string, orderedIds: string[]): void;
  /** Copies everything the Workout Template holds into a new one right after it. */
  duplicateWorkoutTemplate(id: string): WorkoutTemplate;
  deleteWorkoutTemplate(id: string): void;
  /** The active Program's Next Up, from the Workout Templates past Sessions followed; null without an active Program. */
  getNextUp(): NextUp | null;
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

function toProgram({ id, name, goalProfile, active }: typeof schema.programs.$inferSelect): Program {
  return { id, name, goalProfile, active };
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

/** A random version 4 UUID; IDs only need to be unique on this device. */
function randomUuid(): string {
  const hex = Array.from({ length: 16 }, (_, i) => {
    const byte = Math.floor(Math.random() * 256);
    return i === 6 ? (byte & 0x0f) | 0x40 : i === 8 ? (byte & 0x3f) | 0x80 : byte;
  }).map((b) => b.toString(16).padStart(2, "0"));
  return [hex.slice(0, 4), hex.slice(4, 6), hex.slice(6, 8), hex.slice(8, 10), hex.slice(10)].map((g) => g.join("")).join("-");
}

/** Only the metadata fields, so extra fields never reach the database. */
const metadataOf = (e: ExerciseMetadata): ExerciseMetadata => ({
  name: e.name,
  movementPattern: e.movementPattern,
  primaryMuscles: e.primaryMuscles,
  secondaryMuscles: e.secondaryMuscles,
  equipment: e.equipment,
  requiredEquipment: e.requiredEquipment,
  loadType: e.loadType,
  unilateral: e.unilateral,
  notes: e.notes,
});

function validName(name: string, what: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new RangeError(`a ${what} needs a name`);
  return trimmed;
}

function validProgram({ name, goalProfile }: ProgramSettings): ProgramSettings {
  if (!isGoalProfile(goalProfile)) throw new RangeError(`unknown Goal Profile: ${String(goalProfile)}`);
  return { name: validName(name, "Program"), goalProfile };
}

const toWorkoutTemplate = ({ id, programId, name }: typeof schema.workoutTemplates.$inferSelect): WorkoutTemplate => ({
  id,
  programId,
  name,
});

function validMetadata(m: ExerciseMetadata): ExerciseMetadata {
  const problems = metadataProblems(m);
  if (problems.length > 0) throw new RangeError(`invalid Exercise: ${problems.join(", ")}`);
  return { ...metadataOf(m), name: m.name.trim(), requiredEquipment: requirementOf(m.requiredEquipment) };
}

function fromCustomRow(row: typeof schema.customExercises.$inferSelect): Exercise {
  return {
    id: row.id,
    name: row.name,
    equipment: row.equipment,
    level: null,
    category: "custom",
    primaryMuscles: row.primaryMuscles,
    secondaryMuscles: row.secondaryMuscles,
    instructions: [],
    movementPattern: row.movementPattern,
    requiredEquipment: row.requiredEquipment,
    equipmentCategories: categoriesOfRequirement(row.requiredEquipment),
    loadType: row.loadType,
    unilateral: row.unilateral,
    cues: [],
    custom: true,
    overridden: false,
    excluded: false,
    notes: row.notes,
    photoUri: row.photoUri,
  };
}

export function createAppDataApi(
  db: AppDatabase,
  bundled: BundledExercise[] = bundledExercises.map((e) => ({ ...e, ...(enrichments as Record<string, ExerciseEnrichment>)[e.id] })),
  images: Record<string, number[]> = {},
): AppDataApi {
  const allExercises = (): Exercise[] => {
    const excluded = new Set(
      db
        .select()
        .from(schema.excludedExercises)
        .all()
        .map((r) => r.exerciseId),
    );
    const overrides = new Map(
      db
        .select()
        .from(schema.exerciseOverrides)
        .all()
        .map((r) => [r.exerciseId, r.metadata]),
    );
    const custom = db.select().from(schema.customExercises).orderBy(asc(schema.customExercises.name)).all().map(fromCustomRow);
    return [
      ...bundled.map((e) => {
        const plain: Exercise = {
          ...e,
          requiredEquipment: requiredEquipmentOf(e),
          custom: false,
          overridden: false,
          excluded: false,
          notes: "",
          photoUri: null,
        };
        const override = overrides.get(e.id);
        return { ...(override ? applyMetadata(plain, override) : plain), overridden: !!override, excluded: excluded.has(e.id) };
      }),
      ...custom.map((e) => ({ ...e, excluded: excluded.has(e.id) })),
    ];
  };
  const findExercise = (id: string) => {
    const exercise = allExercises().find((e) => e.id === id);
    if (!exercise) throw new RangeError(`no Exercise ${id}`);
    return exercise;
  };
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
  const listPrograms = (): Program[] =>
    db
      .select()
      .from(schema.programs)
      .orderBy(sql`rowid`)
      .all()
      .map(toProgram);
  const findProgram = (id: string) => {
    const program = listPrograms().find((p) => p.id === id);
    if (!program) throw new RangeError(`no Program ${id}`);
    return program;
  };
  const getActiveProgram = () => listPrograms().find((p) => p.active) ?? null;
  const listWorkoutTemplates = (programId: string) =>
    db
      .select()
      .from(schema.workoutTemplates)
      .where(eq(schema.workoutTemplates.programId, programId))
      .orderBy(asc(schema.workoutTemplates.position))
      .all()
      .map(toWorkoutTemplate);
  const findWorkoutTemplate = (id: string) => {
    const row = db.select().from(schema.workoutTemplates).where(eq(schema.workoutTemplates.id, id)).get();
    if (!row) throw new RangeError(`no Workout Template ${id}`);
    return row;
  };
  type WorkoutTemplateContent = Omit<typeof schema.workoutTemplates.$inferInsert, "id" | "position">;
  const insertWorkoutTemplateAt = (content: WorkoutTemplateContent, position: number, into: Pick<AppDatabase, "insert"> = db) =>
    toWorkoutTemplate(
      into
        .insert(schema.workoutTemplates)
        .values({ ...content, id: randomUuid(), position })
        .returning()
        .get(),
    );
  return {
    listPrograms,
    getProgram: (id) => listPrograms().find((p) => p.id === id) ?? null,
    getActiveProgram,
    createProgram(settings) {
      const values = validProgram(settings);
      const active = listPrograms().length === 0;
      return toProgram(
        db
          .insert(schema.programs)
          .values({ ...values, id: randomUuid(), active })
          .returning()
          .get(),
      );
    },
    updateProgram(id, settings) {
      const values = validProgram(settings);
      findProgram(id);
      db.update(schema.programs).set(values).where(eq(schema.programs.id, id)).run();
    },
    deleteProgram(id) {
      findProgram(id);
      db.transaction((tx) => {
        tx.delete(schema.workoutTemplates).where(eq(schema.workoutTemplates.programId, id)).run();
        tx.delete(schema.programs).where(eq(schema.programs.id, id)).run();
      });
    },
    setActiveProgram(id) {
      if (id !== null) findProgram(id);
      db.transaction((tx) => {
        tx.update(schema.programs).set({ active: false }).run();
        if (id !== null) tx.update(schema.programs).set({ active: true }).where(eq(schema.programs.id, id)).run();
      });
    },
    listWorkoutTemplates,
    addWorkoutTemplate(programId, name) {
      const valid = validName(name, "Workout Template");
      findProgram(programId);
      const last = db
        .select({ position: max(schema.workoutTemplates.position) })
        .from(schema.workoutTemplates)
        .where(eq(schema.workoutTemplates.programId, programId))
        .get();
      return insertWorkoutTemplateAt({ programId, name: valid }, (last?.position ?? -1) + 1);
    },
    renameWorkoutTemplate(id, name) {
      const valid = validName(name, "Workout Template");
      findWorkoutTemplate(id);
      db.update(schema.workoutTemplates).set({ name: valid }).where(eq(schema.workoutTemplates.id, id)).run();
    },
    reorderWorkoutTemplates(programId, orderedIds) {
      const current = listWorkoutTemplates(programId).map((t) => t.id);
      const same =
        orderedIds.length === current.length &&
        new Set(orderedIds).size === current.length &&
        orderedIds.every((id) => current.includes(id));
      if (!same) throw new RangeError("a new order must list each of the Program's Workout Templates once");
      db.transaction((tx) => {
        for (const [position, id] of orderedIds.entries()) {
          tx.update(schema.workoutTemplates).set({ position }).where(eq(schema.workoutTemplates.id, id)).run();
        }
      });
    },
    duplicateWorkoutTemplate(id) {
      // Copy the whole row, so every column the template holds carries over; only its identity and place are new.
      const { id: _id, position: _position, ...content } = findWorkoutTemplate(id);
      const siblings = listWorkoutTemplates(content.programId).map((t) => t.id);
      const at = siblings.indexOf(id) + 1;
      return db.transaction((tx) => {
        for (const [index, siblingId] of siblings.entries()) {
          tx.update(schema.workoutTemplates)
            .set({ position: index < at ? index : index + 1 })
            .where(eq(schema.workoutTemplates.id, siblingId))
            .run();
        }
        return insertWorkoutTemplateAt(content, at, tx);
      });
    },
    deleteWorkoutTemplate(id) {
      findWorkoutTemplate(id);
      db.delete(schema.workoutTemplates).where(eq(schema.workoutTemplates.id, id)).run();
    },
    getNextUp() {
      const program = getActiveProgram();
      if (!program) return null;
      const performed = db
        .select({ workoutTemplateId: schema.sessions.workoutTemplateId })
        .from(schema.sessions)
        .where(isNotNull(schema.sessions.workoutTemplateId))
        .orderBy(desc(schema.sessions.startedAt))
        .all()
        .map((r) => r.workoutTemplateId!);
      return { program, workoutTemplate: nextUp(listWorkoutTemplates(program.id), performed) };
    },
    listExercises({ activeGymProfileOnly, excluded = false, ...filter } = {}) {
      const matches = filterExercises(
        allExercises().filter((e) => e.excluded === excluded),
        filter,
      );
      const active = activeGymProfileOnly && !excluded ? getActiveGymProfile() : null;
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
    getExercise: (id) => allExercises().find((e) => e.id === id) ?? null,
    getAlternatives(id) {
      const exercises = allExercises();
      const exercise = exercises.find((e) => e.id === id);
      if (!exercise) return { samePattern: [], sameMuscles: [] };
      return alternativesFor(
        exercise,
        exercises,
        getActiveGymProfile() ?? {
          equipment: [...new Set(exercises.flatMap((e) => [...(e.equipment ? [e.equipment] : []), ...e.requiredEquipment]))],
        },
      );
    },
    excludeExercise(id) {
      findExercise(id);
      db.insert(schema.excludedExercises).values({ exerciseId: id }).onConflictDoNothing().run();
    },
    restoreExercise(id) {
      db.delete(schema.excludedExercises).where(eq(schema.excludedExercises.exerciseId, id)).run();
    },
    createCustomExercise({ photoUri, ...metadata }) {
      const row = db
        .insert(schema.customExercises)
        .values({ ...validMetadata(metadata), id: randomUuid(), photoUri })
        .returning()
        .get();
      return fromCustomRow(row);
    },
    updateExercise(id, metadata) {
      const exercise = findExercise(id);
      const edited = validMetadata(metadata);
      if (exercise.custom) {
        db.update(schema.customExercises).set(edited).where(eq(schema.customExercises.id, id)).run();
        return;
      }
      const original = bundled.find((e) => e.id === id)!;
      const changes = metadataChanges(metadataOf({ ...original, requiredEquipment: requiredEquipmentOf(original), notes: "" }), edited);
      if (Object.keys(changes).length === 0) {
        db.delete(schema.exerciseOverrides).where(eq(schema.exerciseOverrides.exerciseId, id)).run();
        return;
      }
      db.insert(schema.exerciseOverrides)
        .values({ exerciseId: id, metadata: changes })
        .onConflictDoUpdate({ target: schema.exerciseOverrides.exerciseId, set: { metadata: changes } })
        .run();
    },
    setExercisePhoto(id, photoUri) {
      if (!findExercise(id).custom) throw new RangeError(`only a Custom Exercise has a photo: ${id}`);
      db.update(schema.customExercises).set({ photoUri }).where(eq(schema.customExercises.id, id)).run();
    },
    resetExercise(id) {
      findExercise(id);
      db.delete(schema.exerciseOverrides).where(eq(schema.exerciseOverrides.exerciseId, id)).run();
    },
    getExerciseImages(id) {
      const photo = allExercises().find((e) => e.id === id)?.photoUri;
      return photo ? [{ uri: photo }] : (images[id] ?? []);
    },
    getExerciseFilterOptions: () => libraryFilterOptions(allExercises()),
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
