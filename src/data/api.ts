import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { isWeightUnit, type WeightUnit } from "../domain/units";
import { filterExercises, libraryFilterOptions, type LibraryExercise, type LibraryFilter } from "../domain/exercise-library";
import bundledExercises from "../../assets/free-exercise-db/exercises.json";
import { alternativesFor, type Alternatives } from "../domain/alternatives";
import { suggestExercises, type ExerciseSuggestion } from "../domain/exercise-suggestions";
import type { GymProfile, GymProfileSettings } from "../domain/gym-profile";
import enrichments from "../../assets/exercise-enrichment.json";
import type { ExerciseEnrichment, LoadType } from "../domain/exercise-enrichment";
import {
  followLoadType,
  startingSetPrescription,
  measured,
  measureFor,
  setPrescriptionProblems,
  type SetPrescription,
} from "../domain/set-prescription";
import { isExpectedMinutes } from "../domain/session-length";
import { activeTargets, isTrainingExperience, type ActiveTargets, type TrainingExperience } from "../domain/goal-profile-targets";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, max, sql } from "drizzle-orm";
import { planAdvice, type PlanAdvice, type SetsChange } from "../domain/plan-advice";
import { isGoalProfile, nextUp, type GoalProfile } from "../domain/program";
import { starterProgram, type StarterProgram, type DaysPerWeek } from "../domain/starter-program";
import {
  copyPlacement,
  groupingKeeping,
  groupSuperset,
  normalizeSupersets,
  orderKeeping,
  supersetsStayTogether,
  type SupersetAssignment,
} from "../domain/superset";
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
import { reviewWeekStart, weekIsReady, weeklyReview, type WeeklyReview } from "../domain/weekly-review";
import {
  dayOf,
  DEFAULT_REMINDER,
  isDay,
  FIRST_WEEKDAYS,
  isReminder,
  isTrainingDays,
  plannedDay,
  addDays,
  startOf,
  type Day,
  type FirstWeekday,
  type Reminder,
  type TrainingDays,
} from "../domain/training-days";
import { bodyWeightByDay } from "../domain/trend-weight";
import { weekStart } from "../domain/weekly-analytics";
import { sessionInsights, type Insight, type TrainingRecord } from "../domain/best-practice-checks";
import { createBackupApi, type BackupApi } from "./backup";
import { readBugReportFacts, type BugReportFacts } from "./bug-report";
import { randomUuid } from "./ids";
import { builtOnce } from "./prepared";
import { createImportApi, type ImportApi } from "./imports";
import { createSessionApi, type Session, type SessionApi } from "./sessions";
import { createWeighInApi, type WeighIn, type WeighInApi } from "./weigh-ins";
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
  /** One the user wants at hand: it stands first where an Exercise is looked for. */
  favorite: boolean;
  /** An Excluded Exercise is never offered as an Alternative. */
  excluded: boolean;
  /** Gym Profile Equipment tags it needs; any one required bar satisfies its bar. */
  requiredEquipment: string[];
  notes: string;
  photoUri: string | null;
  /** A Custom Exercise the user deleted: only past Sessions still name it. It is an Excluded one too, so nothing offers it. */
  deleted: boolean;
}

export interface CustomExerciseInput extends ExerciseMetadata {
  photoUri: string | null;
}

const DEFAULT_REST_SECONDS = 90;

interface RestSettings {
  /** Whether the rest is adapted to the set just logged. */
  adaptRest: boolean;
  /** Whether the end of a rest vibrates, and whether it plays a sound. */
  restVibration: boolean;
  restSound: boolean;
}

const DEFAULT_REST_SETTINGS: RestSettings = { adaptRest: true, restVibration: true, restSound: true };

interface ProgramSettings {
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
  /** How long its Sessions are expected to take, in minutes; null to go by its sets. */
  expectedMinutes: number | null;
}

export type ExerciseSlot = SetPrescription & SlotFacts;

/** What an Exercise Slot holds beside its Set Prescription. */
interface SlotFacts {
  id: string;
  workoutTemplateId: string;
  exerciseId: string;
  /** The Exercise's current name; null if the Exercise no longer exists. */
  exerciseName: string | null;
  /** The Exercise's current Load Type; null if the Exercise no longer exists. The Set Prescription follows it. */
  loadType: LoadType | null;
  /**
   * The Load Type the saved Set Prescription was written for. When it differs from `loadType`, the
   * targets that no longer mean the same thing are shown as new defaults until the slot is saved again.
   */
  prescribedFor: LoadType;
  /** The Superset this slot is in, shared with its adjacent neighbours in it; null for a single slot. */
  supersetId: string | null;
}

/** An onboarding step after the first Gym Profile. */
export type PendingOnboardingStep = "weigh-in" | "starter-program";
/**
 * What the database's `user_version` holds, which is this install's progress, not the user's data: it is in no table and no
 * Backup. The pending onboarding step is its remainder after dividing by `STATE_STEPS`, and the Weekly Review last seen the
 * rest, as the calendar day of its first day counted from 1970; 0 in either, what every database starts with, means none.
 */
const STATE_STEPS = 4;
/** Indexed by the remainder: 0 means no step is pending. */
const PENDING_STEPS = [null, "weigh-in", "starter-program"] as const;

/** A Weekly Review's week as the number of its first day, which never changes with a clock change or a time zone. */
const reviewWeekNumber = (startedAt: number) => {
  const first = new Date(startedAt);
  return Date.UTC(first.getFullYear(), first.getMonth(), first.getDate()) / 86_400_000;
};

/** The column of the approved tables that applies while the user has chosen no Training Experience. */
const UNCHOSEN_EXPERIENCE: TrainingExperience = "intermediate";

interface NextUp {
  program: Program;
  /** Null while the active Program has no Workout Templates. */
  workoutTemplate: WorkoutTemplate | null;
}

/** When the Next Up is planned for: its Planned Day, and what that is reckoned from. */
export interface PlannedNextUp {
  workoutTemplate: WorkoutTemplate;
  trainingDays: TrainingDays;
  today: Day;
  day: Day;
  /** The day without the push-back; another than `day` only where it was pushed back. */
  usualDay: Day;
}

/** A bundled image (from `require`) or a photo on the device. */
type ExerciseImage = number | { uri: string };

/** What was trained and what it is judged by; `targets` is null until a Goal Profile and a Training Experience are chosen. */
interface PerformedTraining extends Omit<TrainingRecord, "sessions" | "weighIns" | "exerciseOf" | "targets"> {
  /** Finished Sessions, newest first. */
  sessions: Session[];
  weighIns: WeighIn[];
  exerciseOf: (exerciseId: string) => Exercise | null;
  targets: ActiveTargets | null;
}

export interface AppDataApi extends SessionApi, BackupApi, ImportApi, WeighInApi {
  /** What a bug report says about the database: counts and versions, nothing the user entered. */
  getBugReportFacts(): BugReportFacts;
  /** With `activeGymProfileOnly`, hides Exercises the active Gym Profile cannot support. Lists only Excluded Exercises with `excluded`, else none of them; the Excluded Exercises to restore are all listed, whatever the Gym Profile. */
  listExercises(filter?: LibraryFilter & { activeGymProfileOnly?: boolean; excluded?: boolean }): Exercise[];
  getExercise(id: string): Exercise | null;
  getExerciseImages(id: string): ExerciseImage[];
  /** Same Pattern and Same Muscles Alternatives supported by the active Gym Profile (all when none is active), never Excluded Exercises. */
  getAlternatives(id: string): Alternatives<Exercise>;
  /** For each of an Import Source's exercise names, the Exercises it may mean, most likely first, never Excluded Exercises. */
  suggestExercisesFor(names: readonly string[]): Map<string, ExerciseSuggestion<Exercise>[]>;
  excludeExercise(id: string): void;
  restoreExercise(id: string): void;
  setFavorite(id: string, favorite: boolean): void;
  createCustomExercise(input: CustomExerciseInput): Exercise;
  /** Edits a Custom Exercise in place; stores edits to a bundled Exercise as overrides of its bundled data. */
  updateExercise(id: string, metadata: ExerciseMetadata): void;
  setExercisePhoto(id: string, photoUri: string | null): void;
  /** The names of the Workout Templates with the Exercise in them, by Program and in its order. */
  listTemplatesWith(exerciseId: string): string[];
  /** Deletes a Custom Exercise, with its Exercise Slots and Exercise Mappings. The Sessions it was done in keep it. */
  deleteCustomExercise(id: string): void;
  /** Restores a bundled Exercise's bundled data; a Custom Exercise has nothing to reset. */
  resetExercise(id: string): ExerciseMetadata;
  getExerciseFilterOptions(): { muscles: string[]; equipment: string[] };
  getWeightUnit(): WeightUnit | null;
  setWeightUnit(unit: WeightUnit): void;
  /** The weekday a week begins with: Monday until Sunday is chosen. */
  getFirstWeekday(): FirstWeekday;
  setFirstWeekday(firstWeekday: FirstWeekday): void;
  /** The user's Goal Profile, which the active targets are for; null until chosen. A Program has its own. */
  getGoalProfile(): GoalProfile | null;
  setGoalProfile(goalProfile: GoalProfile): void;
  /** The user's Training Experience, which scales every Goal Profile's targets; null until chosen. */
  getTrainingExperience(): TrainingExperience | null;
  setTrainingExperience(trainingExperience: TrainingExperience): void;
  /** The targets of the chosen Goal Profile scaled by the Training Experience; null until both are chosen. */
  getActiveTargets(): ActiveTargets | null;
  /** Seconds of rest after a set of an Exercise without a Set Prescription (freestyle); 0 starts no Rest Timer. 90 until changed. */
  getDefaultRestSeconds(): number;
  setDefaultRestSeconds(seconds: number): void;
  /** How the Rest Timer behaves; every switch is as `DEFAULT_REST_SETTINGS` until changed. */
  getRestSettings(): RestSettings;
  setRestSettings(changes: Partial<RestSettings>): void;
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
  /** Active from the start when no other Program is. */
  createProgram(settings: ProgramSettings): Program;
  updateProgram(id: string, settings: ProgramSettings): void;
  /**
   * The Starter Program for a number of training days a week, from the Goal Profile, Training Experience and active Gym
   * Profile, which must all be chosen. Nothing is saved.
   */
  suggestStarterProgram(trainingDays: DaysPerWeek): StarterProgram;
  /**
   * The onboarding step still to be answered, so that closing the app comes back to it. It is this install's progress, not
   * the user's data: it is in no table and no Backup.
   */
  getPendingOnboardingStep(): PendingOnboardingStep | null;
  setPendingOnboardingStep(step: PendingOnboardingStep | null): void;
  /**
   * The Weekly Review of the last completed week (from `getFirstWeekday`, local time) from the finished Sessions and Weigh-ins; null
   * until a Goal Profile and a Training Experience are chosen.
   */
  getWeeklyReview(): WeeklyReview | null;
  /**
   * What was trained, as everything that judges it reads it. An Exercise that was excluded or deleted since is still in it: neither
   * undoes the sets it was performed with. With `range` only the Sessions that started in it, as `listSessions` has it.
   */
  getTrainingRecord(range?: { from?: number; before?: number }): PerformedTraining;
  /** The Insights on a finished Session and the totals of its week; null while no Goal Profile or Training Experience gives targets. */
  getSessionInsights(sessionId: string): Insight[] | null;
  /**
   * Whether the last completed week has a Weekly Review to show (`WeeklyReview.ready`) that has not been opened: what the home
   * badge shows. It reads only that week's Sessions.
   */
  hasNewWeeklyReview(): boolean;
  /**
   * `getWeeklyReview`, noting that the one it returns was seen if it is ready: an empty week is not seen, so the review stays
   * new for when Sessions are added to it later. Like the onboarding step, what was seen is in no table and no Backup.
   */
  openWeeklyReview(): WeeklyReview | null;
  /**
   * What the answers to how a finished Session and the one before it felt say about its Workout Template's plan. Null for any but the
   * Workout Template's newest Session, and once the Workout Template is gone. Nothing changes until `updateSetPrescription`.
   */
  getPlanAdvice(sessionId: string): PlanAdvice | null;
  /** Changes an Exercise Slot's sets as advised. */
  applyPlanAdvice(change: SetsChange): void;
  /** Saves what `suggestStarterProgram` suggests for those training days as a Program, and makes it the active one. */
  createStarterProgram(trainingDays: DaysPerWeek): Program;
  /**
   * Copies a Program with its Workout Templates and Exercise Slots into a new, inactive one named "<name> copy". The
   * Supersets of the copy have ids of their own.
   */
  duplicateProgram(id: string): Program;
  /** Deletes its Workout Templates too; past Sessions keep their reference. Deleting the active Program leaves none active. */
  deleteProgram(id: string): void;
  /** Activates one Program, or none with `null`. */
  setActiveProgram(id: string | null): void;
  /** A Program's Workout Templates in rotation order. */
  listWorkoutTemplates(programId: string): WorkoutTemplate[];
  /** Appends a Workout Template to the end of the rotation. */
  addWorkoutTemplate(programId: string, name: string): WorkoutTemplate;
  renameWorkoutTemplate(id: string, name: string): void;
  /** Sets how long the Sessions started from it are expected to take, in minutes, or null to go by its sets. */
  setWorkoutTemplateMinutes(id: string, minutes: number | null): void;
  /**
   * `orderedIds` must hold each of the Program's Workout Templates exactly once, but for `beingDeleted`: one hidden with
   * an Undo on offer, which keeps its place.
   */
  reorderWorkoutTemplates(programId: string, orderedIds: string[], beingDeleted?: string | null): void;
  /** Copies everything the Workout Template holds into a new one right after it. */
  duplicateWorkoutTemplate(id: string): WorkoutTemplate;
  deleteWorkoutTemplate(id: string): void;
  getWorkoutTemplate(id: string): WorkoutTemplate | null;
  /** A Workout Template's Exercise Slots in order. */
  listExerciseSlots(workoutTemplateId: string): ExerciseSlot[];
  /** Appends an Exercise Slot whose Set Prescription starts from the Program's Goal Profile; never for an Excluded Exercise. */
  addExerciseSlot(workoutTemplateId: string, exerciseId: string): ExerciseSlot;
  /** The prescription says what its range counts, so that a distance is `Km`; that must be what the Exercise's current Load Type counts. */
  updateSetPrescription(id: string, prescription: SetPrescription): void;
  /**
   * `orderedIds` must hold each of the Workout Template's Exercise Slots exactly once and keep each Superset's slots
   * adjacent. In these three edits, `beingDeleted` names an Exercise Slot hidden with an Undo on offer: the edit is of the
   * slots that show, and that one is kept where Undo can bring it back.
   */
  reorderExerciseSlots(workoutTemplateId: string, orderedIds: string[], beingDeleted?: string | null): void;
  /** Copies the Exercise Slot with its Set Prescription right after it, in the same Superset. */
  duplicateExerciseSlot(id: string, beingDeleted?: string | null): ExerciseSlot;
  /** Deleting a slot of a two-slot Superset dissolves the Superset. */
  deleteExerciseSlot(id: string): void;
  /**
   * Groups two or more adjacent Exercise Slots into a new Superset and returns its id. The slots leave
   * any Superset they were in; a Superset left with one slot dissolves.
   */
  groupSuperset(workoutTemplateId: string, slotIds: string[], beingDeleted?: string | null): string;
  /** Turns a Superset's slots back into single slots. */
  ungroupSuperset(workoutTemplateId: string, supersetId: string): void;
  /** The active Program's Next Up, from the Workout Templates finished Sessions followed; null without an active Program. */
  getNextUp(): NextUp | null;
  /** A Program's Training Days; null for one with an order only. */
  getTrainingDays(programId: string): TrainingDays | null;
  /** Other weekdays end the push-backs of the Program's Workout Templates; another time of day alone leaves them. */
  setTrainingDays(programId: string, trainingDays: TrainingDays | null): void;
  /** The day the Next Up is planned for; null without Training Days or a Next Up, and while a Session is unfinished. */
  getPlannedNextUp(): PlannedNextUp | null;
  /** Pushes a Workout Template back to `day`, until it is done once; null takes that back. The others keep their usual days. */
  pushBack(workoutTemplateId: string, day: Day | null): void;
  /** How long before a Planned Day's time its Reminder comes; an hour until changed. */
  getReminder(): Reminder;
  setReminder(reminder: Reminder): void;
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

const toWorkoutTemplate = ({ id, programId, name, expectedMinutes }: typeof schema.workoutTemplates.$inferSelect): WorkoutTemplate => ({
  id,
  programId,
  name,
  expectedMinutes,
});

/** Checks that `orderedIds` lists each of `current` exactly once. */
function assertSameItems(orderedIds: readonly string[], current: readonly string[], what: string) {
  const same =
    orderedIds.length === current.length && new Set(orderedIds).size === current.length && orderedIds.every((id) => current.includes(id));
  if (!same) throw new RangeError(`a new order must list each of the ${what} once`);
}

function validSetPrescription(prescription: SetPrescription): SetPrescription {
  const problems = setPrescriptionProblems(prescription);
  if (problems.length > 0) throw new RangeError(`invalid Set Prescription: ${problems.join(", ")}`);
  const { sets, measure, min, max: top, rir, restSeconds, loadKg } = prescription;
  return { sets, ...measured(measure, { min, max: top }), rir, restSeconds, loadKg };
}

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
    favorite: false,
    excluded: row.deleted,
    notes: row.notes,
    photoUri: row.photoUri,
    deleted: row.deleted,
  };
}

/** A bundled Exercise with its enrichment; the bundled data holds one entry per Exercise, so a missing one is a build fault. */
function withEnrichment(e: (typeof bundledExercises)[number]): BundledExercise {
  const enrichment = (enrichments as Record<string, ExerciseEnrichment | undefined>)[e.id];
  if (enrichment === undefined) throw new RangeError(`no enrichment for the bundled Exercise ${e.id}`);
  return { ...e, ...enrichment };
}

/** A bundled Exercise as the library shows it: with the user's changes to it applied. */
function fromBundled(
  e: BundledExercise,
  override: Partial<ExerciseMetadata> | undefined,
  marks: Pick<Exercise, "excluded" | "favorite">,
): Exercise {
  const plain: Exercise = {
    ...e,
    requiredEquipment: requiredEquipmentOf(e),
    custom: false,
    overridden: false,
    excluded: false,
    favorite: false,
    notes: "",
    photoUri: null,
    deleted: false,
  };
  return { ...(override ? applyMetadata(plain, override) : plain), overridden: !!override, ...marks };
}

export function createAppDataApi(
  db: AppDatabase,
  bundled: BundledExercise[] = bundledExercises.map((e) => withEnrichment(e)),
  images: Record<string, number[]> = {},
): AppDataApi {
  const givenId = sql.placeholder("id");
  const settingsQuery = builtOnce(() => db.select().from(schema.settings).prepare());
  const settingsRow = () => settingsQuery().get();
  const libraryQueries = builtOnce(() => ({
    excluded: db.select().from(schema.excludedExercises).prepare(),
    favorite: db.select().from(schema.favoriteExercises).prepare(),
    overrides: db.select().from(schema.exerciseOverrides).prepare(),
    custom: db.select().from(schema.customExercises).orderBy(asc(schema.customExercises.name)).prepare(),
  }));
  const exerciseQueries = builtOnce(() => ({
    excluded: db.select().from(schema.excludedExercises).where(eq(schema.excludedExercises.exerciseId, givenId)).prepare(),
    favorite: db.select().from(schema.favoriteExercises).where(eq(schema.favoriteExercises.exerciseId, givenId)).prepare(),
    override: db.select().from(schema.exerciseOverrides).where(eq(schema.exerciseOverrides.exerciseId, givenId)).prepare(),
    custom: db.select().from(schema.customExercises).where(eq(schema.customExercises.id, givenId)).prepare(),
  }));
  /** The Exercise library, or with `only` just those of it. */
  const allExercises = (only?: ReadonlySet<string>): Exercise[] => {
    const queries = libraryQueries();
    const excluded = new Set(queries.excluded.all().map((r) => r.exerciseId));
    const favorite = new Set(queries.favorite.all().map((r) => r.exerciseId));
    const overrides = new Map(queries.overrides.all().map((r) => [r.exerciseId, r.metadata]));
    const wanted = <E extends { id: string }>(exercises: E[]) => (only ? exercises.filter((e) => only.has(e.id)) : exercises);
    const custom = wanted(queries.custom.all()).map(fromCustomRow);
    return [
      ...wanted(bundled).map((e) => fromBundled(e, overrides.get(e.id), { excluded: excluded.has(e.id), favorite: favorite.has(e.id) })),
      ...custom.map((e) => ({ ...e, excluded: e.excluded || excluded.has(e.id), favorite: favorite.has(e.id) })),
    ];
  };
  /** Those there are to find: without the deleted ones, which only what was done with them still reads. */
  const libraryExercises = () => allExercises().filter((e) => !e.deleted);
  const bundledById = new Map(bundled.map((e) => [e.id, e]));
  /** One Exercise by its id, without building the whole library: screens ask for one on every render. */
  const exerciseById = (id: string): Exercise | undefined => {
    const queries = exerciseQueries();
    const marks = { excluded: queries.excluded.get({ id }) !== undefined, favorite: queries.favorite.get({ id }) !== undefined };
    const entry = bundledById.get(id);
    if (entry) {
      return fromBundled(entry, queries.override.get({ id })?.metadata, marks);
    }
    const custom = queries.custom.get({ id });
    return custom && { ...fromCustomRow(custom), ...marks, excluded: custom.deleted || marks.excluded };
  };
  const findExercise = (id: string) => {
    const exercise = exerciseById(id);
    if (!exercise) throw new RangeError(`no Exercise ${id}`);
    return exercise;
  };
  const gymProfilesQuery = builtOnce(() => db.select().from(schema.gymProfiles).orderBy(asc(schema.gymProfiles.id)).prepare());
  const listGymProfiles = () => gymProfilesQuery().all().map(toGymProfile);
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
  const getGoalProfile = () => {
    const stored = settingsRow()?.goalProfile;
    return isGoalProfile(stored) ? stored : null;
  };
  const getTrainingExperience = () => {
    const stored = settingsRow()?.trainingExperience;
    return isTrainingExperience(stored) ? stored : null;
  };
  const experienceInUse = () => getTrainingExperience() ?? UNCHOSEN_EXPERIENCE;
  const saveSettings = (values: Omit<typeof schema.settings.$inferInsert, "id">) =>
    db
      .insert(schema.settings)
      .values({ id: 1, ...values })
      .onConflictDoUpdate({ target: schema.settings.id, set: values })
      .run();
  type ExerciseSlotRow = typeof schema.exerciseSlots.$inferSelect;
  const goalProfileOf = (workoutTemplateId: string) => findProgram(findWorkoutTemplate(workoutTemplateId).programId).goalProfile;
  const toExerciseSlots = (rows: ExerciseSlotRow[]): ExerciseSlot[] => {
    const exercises = new Map(allExercises().map((e) => [e.id, e]));
    const experience = experienceInUse();
    return rows.map(
      ({ id, workoutTemplateId, exerciseId, prescribedFor, sets, targetMin, targetMax, rir, restSeconds, loadKg, supersetId }) => {
        const exercise = exercises.get(exerciseId);
        const range = measured(measureFor(prescribedFor), { min: targetMin, max: targetMax });
        const saved = { sets, ...range, rir, restSeconds, loadKg };
        const prescription = exercise
          ? followLoadType(saved, prescribedFor, exercise.loadType, goalProfileOf(workoutTemplateId), experience)
          : saved;
        return {
          id,
          workoutTemplateId,
          exerciseId,
          exerciseName: exercise?.name ?? null,
          loadType: exercise?.loadType ?? null,
          prescribedFor,
          supersetId,
          ...prescription,
        };
      },
    );
  };
  const toExerciseSlot = (row: ExerciseSlotRow): ExerciseSlot => {
    const [slot] = toExerciseSlots([row]);
    if (slot === undefined) throw new Error(`Exercise Slot ${row.id} was not converted`);
    return slot;
  };
  const exerciseSlotRows = (workoutTemplateId: string, from: Pick<AppDatabase, "select"> = db) =>
    from
      .select()
      .from(schema.exerciseSlots)
      .where(eq(schema.exerciseSlots.workoutTemplateId, workoutTemplateId))
      .orderBy(asc(schema.exerciseSlots.position))
      .all();
  const findExerciseSlot = (id: string) => {
    const row = db.select().from(schema.exerciseSlots).where(eq(schema.exerciseSlots.id, id)).get();
    if (!row) throw new RangeError(`no Exercise Slot ${id}`);
    return row;
  };
  const slotValues = ({ min: targetMin, max: targetMax, measure: _measure, ...rest }: SetPrescription, prescribedFor: LoadType) => ({
    ...rest,
    prescribedFor,
    targetMin,
    targetMax,
  });
  type ExerciseSlotContent = Omit<typeof schema.exerciseSlots.$inferInsert, "id">;
  const insertExerciseSlot = (content: ExerciseSlotContent, into: Pick<AppDatabase, "insert"> = db) =>
    into
      .insert(schema.exerciseSlots)
      .values({ ...content, id: randomUuid() })
      .returning()
      .get();
  /** Copies a Workout Template's Exercise Slots into another. The copy's Supersets get ids of their own, so editing one never touches the other's. */
  const copyExerciseSlots = (fromId: string, toId: string, tx: Pick<AppDatabase, "select" | "insert">) => {
    const supersetIds = new Map<string, string>();
    const copiedSuperset = (supersetId: string | null) => {
      if (supersetId === null) return null;
      if (!supersetIds.has(supersetId)) supersetIds.set(supersetId, randomUuid());
      return supersetIds.get(supersetId)!;
    };
    for (const { id: _slotId, ...slot } of exerciseSlotRows(fromId, tx)) {
      insertExerciseSlot({ ...slot, workoutTemplateId: toId, supersetId: copiedSuperset(slot.supersetId) }, tx);
    }
  };
  /** Stores the slots' order. */
  const placeExerciseSlots = (orderedIds: string[], tx: Pick<AppDatabase, "update">) => {
    for (const [position, id] of orderedIds.entries()) {
      tx.update(schema.exerciseSlots).set({ position }).where(eq(schema.exerciseSlots.id, id)).run();
    }
  };
  /** Stores which Superset each slot is in. */
  const assignSupersets = (assignment: SupersetAssignment, tx: Pick<AppDatabase, "update"> = db) => {
    for (const [id, supersetId] of assignment) {
      tx.update(schema.exerciseSlots).set({ supersetId }).where(eq(schema.exerciseSlots.id, id)).run();
    }
  };
  const storedWeightUnit = (): WeightUnit | null => {
    const row = settingsRow();
    return isWeightUnit(row?.weightUnit) ? row.weightUnit : null;
  };
  const sessions = createSessionApi(db, {
    exercises: allExercises,
    exercise: exerciseById,
    activeGymProfile: getActiveGymProfile,
    // kg until one is chosen, as the screens read it.
    weightUnit: () => storedWeightUnit() ?? "kg",
    workoutTemplate(id) {
      const { name, expectedMinutes } = findWorkoutTemplate(id);
      return { name, expectedMinutes, slots: toExerciseSlots(exerciseSlotRows(id)) };
    },
    setActiveGymProfile,
    exerciseSlotExists: (slotId) =>
      db.select({ id: schema.exerciseSlots.id }).from(schema.exerciseSlots).where(eq(schema.exerciseSlots.id, slotId)).get() !== undefined,
    replaceSlotExercise(slotId, exerciseId) {
      const found = db.select({ id: schema.exerciseSlots.id }).from(schema.exerciseSlots).where(eq(schema.exerciseSlots.id, slotId)).get();
      if (!found) return false;
      db.update(schema.exerciseSlots).set({ exerciseId }).where(eq(schema.exerciseSlots.id, slotId)).run();
      return true;
    },
    goalProfileOf(workoutTemplateId) {
      const template =
        workoutTemplateId === null
          ? undefined
          : db.select().from(schema.workoutTemplates).where(eq(schema.workoutTemplates.id, workoutTemplateId)).get();
      const program = template && db.select().from(schema.programs).where(eq(schema.programs.id, template.programId)).get();
      return program?.goalProfile ?? null;
    },
    trainingExperience: experienceInUse,
    bodyWeightByDay: () => bodyWeightByDay(weighIns.listWeighIns()),
  });
  const getActiveTargets = () => {
    const goalProfile = getGoalProfile();
    const trainingExperience = getTrainingExperience();
    return goalProfile && trainingExperience ? activeTargets(goalProfile, trainingExperience) : null;
  };
  const weighIns = createWeighInApi(db);
  const readState = () => db.get<{ state: number }>(sql`SELECT user_version AS state FROM pragma_user_version`).state;
  // A PRAGMA takes no bound value; the text is a whole number made here.
  const writeState = (state: number) => db.run(sql.raw(`PRAGMA user_version = ${Math.trunc(state)}`));
  const trainingDaysOf = (programId: string): TrainingDays | null => {
    const row = db.select().from(schema.programs).where(eq(schema.programs.id, programId)).get();
    if (!row) throw new RangeError(`no Program ${programId}`);
    const { trainingWeekdays: weekdays, trainingTime: time } = row;
    if (!Array.isArray(weekdays) || time === null) return null;
    return isTrainingDays({ weekdays, time }) ? { weekdays, time } : null;
  };
  const getNextUp = (): NextUp | null => {
    const program = getActiveProgram();
    if (!program) return null;
    const performed = db
      .select({ workoutTemplateId: schema.sessions.workoutTemplateId })
      .from(schema.sessions)
      .where(and(isNotNull(schema.sessions.workoutTemplateId), isNotNull(schema.sessions.endedAt)))
      .orderBy(desc(schema.sessions.startedAt), desc(sql`rowid`))
      .all()
      .map((r) => r.workoutTemplateId!);
    return { program, workoutTemplate: nextUp(listWorkoutTemplates(program.id), performed) };
  };
  const getFirstWeekday = (): FirstWeekday => (settingsRow()?.firstWeekday === 6 ? 6 : 0);
  const getTrainingRecord = (range?: { from?: number; before?: number }): PerformedTraining => {
    // The library is built once, for the Sessions and for what judges them.
    const library = allExercises();
    const exercises = new Map(library.map((e) => [e.id, e]));
    return {
      sessions: sessions.listSessions(range, library),
      weighIns: weighIns.listWeighIns(),
      exerciseOf: (exerciseId) => exercises.get(exerciseId) ?? null,
      targets: getActiveTargets(),
      firstWeekday: getFirstWeekday(),
    };
  };
  const readWeeklyReview = () => {
    // Without targets there is nothing to judge by, so the history is not read.
    const targets = getActiveTargets();
    return targets && weeklyReview({ ...getTrainingRecord(), targets }, Date.now());
  };
  const getSessionInsights = (sessionId: string) => {
    const targets = getActiveTargets();
    if (!targets) return null;
    const session = sessions.getSession(sessionId);
    if (!session) throw new RangeError(`no Session ${sessionId}`);
    const firstWeekday = getFirstWeekday();
    const week = { from: weekStart(session.startedAt, firstWeekday), before: weekStart(session.startedAt, firstWeekday, -1) };
    return sessionInsights({ ...getTrainingRecord(week), targets }, session, Date.now());
  };
  const suggestStarterProgram = (trainingDays: DaysPerWeek) => {
    const goalProfile = getGoalProfile();
    const trainingExperience = getTrainingExperience();
    const gymProfile = getActiveGymProfile();
    if (!goalProfile || !trainingExperience || !gymProfile) {
      throw new RangeError("a Starter Program needs a Goal Profile, a Training Experience and a Gym Profile");
    }
    return starterProgram({ goalProfile, trainingExperience, trainingDays, gymProfile, exercises: allExercises() });
  };
  return {
    ...sessions,
    ...createBackupApi(db),
    ...createImportApi(db, { exercises: libraryExercises }),
    ...weighIns,
    getBugReportFacts: () => readBugReportFacts(db, sessions.getUnfinishedSession() !== null),
    listPrograms,
    getProgram: (id) => listPrograms().find((p) => p.id === id) ?? null,
    getActiveProgram,
    createProgram(settings) {
      const values = validProgram(settings);
      const active = !listPrograms().some((program) => program.active);
      return toProgram(
        db
          .insert(schema.programs)
          .values({ ...values, id: randomUuid(), active })
          .returning()
          .get(),
      );
    },
    suggestStarterProgram,
    getPendingOnboardingStep: () => PENDING_STEPS[readState() % STATE_STEPS] ?? null,
    setPendingOnboardingStep(step) {
      writeState(Math.max(0, PENDING_STEPS.indexOf(step)) + STATE_STEPS * Math.floor(readState() / STATE_STEPS));
    },
    getWeeklyReview: readWeeklyReview,
    getTrainingRecord,
    getSessionInsights,
    hasNewWeeklyReview() {
      const now = Date.now();
      const firstWeekday = getFirstWeekday();
      const week = reviewWeekStart(now, firstWeekday);
      const lastWeek = sessions.listSessions({ from: week, before: weekStart(now, firstWeekday) });
      return (
        weekIsReady(lastWeek, weighIns.listWeighIns(), now, firstWeekday) && Math.floor(readState() / STATE_STEPS) < reviewWeekNumber(week)
      );
    },
    openWeeklyReview() {
      const review = readWeeklyReview();
      if (review?.ready) writeState((readState() % STATE_STEPS) + STATE_STEPS * reviewWeekNumber(review.weekStart));
      return review;
    },
    createStarterProgram(trainingDays) {
      const { name, goalProfile, workoutTemplates } = suggestStarterProgram(trainingDays);
      return db.transaction((tx) => {
        tx.update(schema.programs).set({ active: false }).run();
        const program = toProgram(
          tx.insert(schema.programs).values({ name, goalProfile, id: randomUuid(), active: true }).returning().get(),
        );
        for (const [position, { name: templateName, slots }] of workoutTemplates.entries()) {
          const template = insertWorkoutTemplateAt({ programId: program.id, name: templateName }, position, tx);
          for (const [at, { exerciseId, loadType, prescription }] of slots.entries()) {
            insertExerciseSlot({ workoutTemplateId: template.id, exerciseId, position: at, ...slotValues(prescription, loadType) }, tx);
          }
        }
        return program;
      });
    },
    updateProgram(id, settings) {
      const values = validProgram(settings);
      findProgram(id);
      db.update(schema.programs).set(values).where(eq(schema.programs.id, id)).run();
    },
    duplicateProgram(id) {
      const source = findProgram(id);
      const trainingDays = trainingDaysOf(id);
      return db.transaction((tx) => {
        const copy = toProgram(
          tx
            .insert(schema.programs)
            .values({
              name: `${source.name} copy`,
              goalProfile: source.goalProfile,
              id: randomUuid(),
              active: false,
              trainingWeekdays: trainingDays && [...trainingDays.weekdays],
              trainingTime: trainingDays?.time ?? null,
            })
            .returning()
            .get(),
        );
        for (const [position, template] of listWorkoutTemplates(id).entries()) {
          const { id: _id, ...content } = findWorkoutTemplate(template.id);
          const { position: _position, programId: _programId, pushedBackTo: _pushedBackTo, ...rest } = content;
          const copiedTemplate = insertWorkoutTemplateAt({ ...rest, programId: copy.id }, position, tx);
          copyExerciseSlots(template.id, copiedTemplate.id, tx);
        }
        return copy;
      });
    },
    deleteProgram(id) {
      findProgram(id);
      db.transaction((tx) => {
        const templateIds = listWorkoutTemplates(id).map((t) => t.id);
        if (templateIds.length > 0)
          tx.delete(schema.exerciseSlots).where(inArray(schema.exerciseSlots.workoutTemplateId, templateIds)).run();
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
    setWorkoutTemplateMinutes(id, minutes) {
      findWorkoutTemplate(id);
      if (minutes !== null && !isExpectedMinutes(minutes)) throw new RangeError(`cannot expect a Session of ${minutes} minutes`);
      db.update(schema.workoutTemplates).set({ expectedMinutes: minutes }).where(eq(schema.workoutTemplates.id, id)).run();
    },
    reorderWorkoutTemplates(programId, shownIds, beingDeleted = null) {
      const templates = listWorkoutTemplates(programId).map((t) => ({ id: t.id, supersetId: null }));
      const orderedIds = orderKeeping(templates, beingDeleted, shownIds);
      assertSameItems(
        orderedIds,
        templates.map((t) => t.id),
        "Program's Workout Templates",
      );
      db.transaction((tx) => {
        for (const [position, id] of orderedIds.entries()) {
          tx.update(schema.workoutTemplates).set({ position }).where(eq(schema.workoutTemplates.id, id)).run();
        }
      });
    },
    duplicateWorkoutTemplate(id) {
      // Copy the whole row, so every column the template holds carries over; only its identity and place are new, and its day is its own.
      const { id: _id, position: _position, pushedBackTo: _pushedBackTo, ...content } = findWorkoutTemplate(id);
      const siblings = listWorkoutTemplates(content.programId).map((t) => t.id);
      const at = siblings.indexOf(id) + 1;
      return db.transaction((tx) => {
        for (const [index, siblingId] of siblings.entries()) {
          tx.update(schema.workoutTemplates)
            .set({ position: index < at ? index : index + 1 })
            .where(eq(schema.workoutTemplates.id, siblingId))
            .run();
        }
        const copy = insertWorkoutTemplateAt(content, at, tx);
        copyExerciseSlots(id, copy.id, tx);
        return copy;
      });
    },
    deleteWorkoutTemplate(id) {
      findWorkoutTemplate(id);
      db.transaction((tx) => {
        tx.delete(schema.exerciseSlots).where(eq(schema.exerciseSlots.workoutTemplateId, id)).run();
        tx.delete(schema.workoutTemplates).where(eq(schema.workoutTemplates.id, id)).run();
      });
    },
    getWorkoutTemplate(id) {
      const row = db.select().from(schema.workoutTemplates).where(eq(schema.workoutTemplates.id, id)).get();
      return row ? toWorkoutTemplate(row) : null;
    },
    listExerciseSlots: (workoutTemplateId) => toExerciseSlots(exerciseSlotRows(workoutTemplateId)),
    addExerciseSlot(workoutTemplateId, exerciseId) {
      const template = findWorkoutTemplate(workoutTemplateId);
      const exercise = findExercise(exerciseId);
      if (exercise.excluded) throw new RangeError(`an Excluded Exercise is never added: ${exerciseId}`);
      const prescription = startingSetPrescription(findProgram(template.programId).goalProfile, exercise, experienceInUse());
      const last = db
        .select({ position: max(schema.exerciseSlots.position) })
        .from(schema.exerciseSlots)
        .where(eq(schema.exerciseSlots.workoutTemplateId, workoutTemplateId))
        .get();
      const row = insertExerciseSlot({
        workoutTemplateId,
        exerciseId,
        position: (last?.position ?? -1) + 1,
        ...slotValues(prescription, exercise.loadType),
      });
      return toExerciseSlot(row);
    },
    updateSetPrescription(id, prescription) {
      const { exerciseId, prescribedFor } = findExerciseSlot(id);
      const loadType = exerciseById(exerciseId)?.loadType ?? prescribedFor;
      if (prescription.measure !== measureFor(loadType)) {
        throw new RangeError(`invalid Set Prescription: it counts ${measureFor(loadType)}, not ${prescription.measure}`);
      }
      const values = slotValues(validSetPrescription(prescription), loadType);
      db.update(schema.exerciseSlots).set(values).where(eq(schema.exerciseSlots.id, id)).run();
    },
    reorderExerciseSlots(workoutTemplateId, shownIds, beingDeleted = null) {
      const rows = exerciseSlotRows(workoutTemplateId);
      const orderedIds = orderKeeping(rows, beingDeleted, shownIds);
      assertSameItems(
        orderedIds,
        rows.map((s) => s.id),
        "Workout Template's Exercise Slots",
      );
      const byId = new Map(rows.map((r) => [r.id, r]));
      if (!supersetsStayTogether(orderedIds.map((id) => byId.get(id)!))) {
        throw new RangeError("a Superset's Exercise Slots must stay adjacent; reorder the Superset as a block");
      }
      db.transaction((tx) => placeExerciseSlots(orderedIds, tx));
    },
    duplicateExerciseSlot(id, beingDeleted = null) {
      const { id: _id, ...content } = findExerciseSlot(id);
      const rows = exerciseSlotRows(content.workoutTemplateId);
      const { after, supersetId } = copyPlacement(rows, id, beingDeleted);
      const siblings = rows.map((s) => s.id);
      const at = siblings.indexOf(after) + 1;
      const row = db.transaction((tx) => {
        for (const [index, siblingId] of siblings.entries()) {
          tx.update(schema.exerciseSlots)
            .set({ position: index < at ? index : index + 1 })
            .where(eq(schema.exerciseSlots.id, siblingId))
            .run();
        }
        return insertExerciseSlot({ ...content, supersetId, position: at }, tx);
      });
      return toExerciseSlot(row);
    },
    deleteExerciseSlot(id) {
      const { workoutTemplateId } = findExerciseSlot(id);
      db.transaction((tx) => {
        tx.delete(schema.exerciseSlots).where(eq(schema.exerciseSlots.id, id)).run();
        assignSupersets(normalizeSupersets(exerciseSlotRows(workoutTemplateId, tx), randomUuid), tx);
      });
    },
    groupSuperset(workoutTemplateId, slotIds, beingDeleted = null) {
      findWorkoutTemplate(workoutTemplateId);
      const ids: string[] = [];
      const newId = () => {
        const id = randomUuid();
        ids.push(id);
        return id;
      };
      const rows = exerciseSlotRows(workoutTemplateId);
      const grouping = groupingKeeping(rows, beingDeleted, slotIds);
      const byId = new Map(rows.map((r) => [r.id, r]));
      const assignment = groupSuperset(
        grouping.order.map((id) => byId.get(id)!),
        grouping.slotIds,
        newId,
      );
      db.transaction((tx) => {
        placeExerciseSlots(grouping.order, tx);
        assignSupersets(assignment, tx);
      });
      const [supersetId] = ids;
      if (supersetId === undefined) throw new Error("grouping a Superset made no Superset id");
      return supersetId;
    },
    ungroupSuperset(workoutTemplateId, supersetId) {
      const members = exerciseSlotRows(workoutTemplateId).filter((s) => s.supersetId === supersetId);
      if (members.length === 0) throw new RangeError(`no Superset ${supersetId} in Workout Template ${workoutTemplateId}`);
      db.transaction((tx) => assignSupersets(new Map(members.map((s) => [s.id, null])), tx));
    },
    getNextUp,
    getTrainingDays: trainingDaysOf,
    setTrainingDays(programId, trainingDays) {
      const before = trainingDaysOf(programId);
      if (trainingDays && !isTrainingDays(trainingDays)) throw new RangeError(`invalid Training Days: ${JSON.stringify(trainingDays)}`);
      const weekdays = trainingDays && [...trainingDays.weekdays];
      db.transaction((tx) => {
        tx.update(schema.programs)
          .set({ trainingWeekdays: weekdays, trainingTime: trainingDays?.time ?? null })
          .where(eq(schema.programs.id, programId))
          .run();
        if (JSON.stringify(weekdays) === JSON.stringify(before?.weekdays ?? null)) return;
        tx.update(schema.workoutTemplates).set({ pushedBackTo: null }).where(eq(schema.workoutTemplates.programId, programId)).run();
      });
    },
    getPlannedNextUp() {
      const next = getNextUp();
      const trainingDays = next && trainingDaysOf(next.program.id);
      if (!next?.workoutTemplate || !trainingDays) return null;
      const today = dayOf(Date.now());
      const { id, startedAt, endedAt } = schema.sessions;
      if (db.select({ id }).from(schema.sessions).where(isNull(endedAt)).get()) return null;
      const doneToday = and(isNotNull(endedAt), gte(startedAt, startOf(today)), lt(startedAt, startOf(addDays(today, 1))));
      const trainedToday = db.select({ id }).from(schema.sessions).where(doneToday).get() !== undefined;
      const { pushedBackTo } = findWorkoutTemplate(next.workoutTemplate.id);
      const { weekdays } = trainingDays;
      return { workoutTemplate: next.workoutTemplate, trainingDays, today, ...plannedDay(weekdays, { today, trainedToday, pushedBackTo }) };
    },
    pushBack(workoutTemplateId, day) {
      findWorkoutTemplate(workoutTemplateId);
      if (day !== null && !isDay(day)) throw new RangeError(`not a day: ${String(day)}`);
      db.update(schema.workoutTemplates).set({ pushedBackTo: day }).where(eq(schema.workoutTemplates.id, workoutTemplateId)).run();
    },
    getReminder() {
      const stored = settingsRow()?.reminder;
      return isReminder(stored) ? stored : DEFAULT_REMINDER;
    },
    setReminder(reminder) {
      if (!isReminder(reminder)) throw new RangeError(`unknown Reminder: ${String(reminder)}`);
      saveSettings({ reminder });
    },
    listExercises({ activeGymProfileOnly, excluded = false, ...filter } = {}) {
      const matches = filterExercises(
        libraryExercises().filter((e) => e.excluded === excluded),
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
    getExercise: (id) => exerciseById(id) ?? null,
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
    suggestExercisesFor: (names) => suggestExercises(names, libraryExercises()),
    excludeExercise(id) {
      findExercise(id);
      db.insert(schema.excludedExercises).values({ exerciseId: id }).onConflictDoNothing().run();
    },
    restoreExercise(id) {
      db.delete(schema.excludedExercises).where(eq(schema.excludedExercises.exerciseId, id)).run();
    },
    setFavorite(id, favorite) {
      const { exerciseId } = schema.favoriteExercises;
      if (!favorite) {
        db.delete(schema.favoriteExercises).where(eq(exerciseId, id)).run();
        return;
      }
      findExercise(id);
      db.insert(schema.favoriteExercises).values({ exerciseId: id }).onConflictDoNothing().run();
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
    listTemplatesWith(exerciseId) {
      const { exerciseSlots, workoutTemplates } = schema;
      return db
        .selectDistinct({ name: workoutTemplates.name, id: workoutTemplates.id, position: workoutTemplates.position })
        .from(workoutTemplates)
        .innerJoin(exerciseSlots, eq(exerciseSlots.workoutTemplateId, workoutTemplates.id))
        .where(eq(exerciseSlots.exerciseId, exerciseId))
        .orderBy(asc(workoutTemplates.programId), asc(workoutTemplates.position))
        .all()
        .map(({ name }) => name);
    },
    deleteCustomExercise(id) {
      if (!findExercise(id).custom) throw new RangeError(`only a Custom Exercise can be deleted: ${id}`);
      const { customExercises, excludedExercises, favoriteExercises, exerciseMappings, exerciseSlots } = schema;
      db.transaction((tx) => {
        const slots = tx.delete(exerciseSlots).where(eq(exerciseSlots.exerciseId, id)).returning().all();
        for (const templateId of new Set(slots.map((slot) => slot.workoutTemplateId)))
          assignSupersets(normalizeSupersets(exerciseSlotRows(templateId, tx), randomUuid), tx);
        tx.delete(exerciseMappings).where(eq(exerciseMappings.exerciseId, id)).run();
        tx.delete(excludedExercises).where(eq(excludedExercises.exerciseId, id)).run();
        tx.delete(favoriteExercises).where(eq(favoriteExercises.exerciseId, id)).run();
        tx.update(customExercises).set({ deleted: true }).where(eq(customExercises.id, id)).run();
      });
    },
    resetExercise(id) {
      const before = metadataOf(findExercise(id));
      db.delete(schema.exerciseOverrides).where(eq(schema.exerciseOverrides.exerciseId, id)).run();
      return before;
    },
    getExerciseImages(id) {
      const photo = exerciseById(id)?.photoUri;
      return photo ? [{ uri: photo }] : (images[id] ?? []);
    },
    getExerciseFilterOptions: () => libraryFilterOptions(libraryExercises()),
    getWeightUnit: storedWeightUnit,
    setWeightUnit(unit) {
      saveSettings({ weightUnit: unit });
    },
    getFirstWeekday,
    setFirstWeekday(firstWeekday) {
      if (!FIRST_WEEKDAYS.includes(firstWeekday))
        throw new RangeError(`a week begins on Monday (0) or Sunday (6), not ${String(firstWeekday)}`);
      saveSettings({ firstWeekday });
    },
    getGoalProfile,
    setGoalProfile(goalProfile) {
      if (!isGoalProfile(goalProfile)) throw new RangeError(`unknown Goal Profile: ${String(goalProfile)}`);
      saveSettings({ goalProfile });
    },
    getTrainingExperience,
    setTrainingExperience(trainingExperience) {
      if (!isTrainingExperience(trainingExperience)) throw new RangeError(`unknown Training Experience: ${String(trainingExperience)}`);
      saveSettings({ trainingExperience });
    },
    getActiveTargets,
    getPlanAdvice(sessionId) {
      const session = sessions.getSession(sessionId);
      const templateId = session?.workoutTemplateId ?? null;
      const template = templateId && db.select().from(schema.workoutTemplates).where(eq(schema.workoutTemplates.id, templateId)).get();
      if (!session || !template) return null;
      const newest = db
        .select({ id: schema.sessions.id })
        .from(schema.sessions)
        .where(and(eq(schema.sessions.workoutTemplateId, template.id), isNotNull(schema.sessions.endedAt)))
        .orderBy(desc(schema.sessions.startedAt), desc(sql`rowid`))
        .get();
      if (newest?.id !== sessionId) return null;
      const before = sessions.getPreviousSession(sessionId);
      const exercises = new Map(allExercises().map((e) => [e.id, e]));
      const slotsOf = (id: string) => toExerciseSlots(exerciseSlotRows(id));
      const weeklySets = new Map<string, number>();
      for (const { id } of db
        .select()
        .from(schema.workoutTemplates)
        .where(eq(schema.workoutTemplates.programId, template.programId))
        .all()) {
        for (const { exerciseId, sets } of slotsOf(id)) {
          for (const muscle of new Set(exercises.get(exerciseId)?.primaryMuscles)) {
            weeklySets.set(muscle, (weeklySets.get(muscle) ?? 0) + sets);
          }
        }
      }
      return planAdvice({
        sessions: before ? [session, before] : [session],
        slots: slotsOf(template.id).flatMap(({ id, exerciseId, sets, supersetId }) => {
          const exercise = exercises.get(exerciseId);
          return exercise ? [{ id, sets, supersetId, exerciseName: exercise.name, primaryMuscles: exercise.primaryMuscles }] : [];
        }),
        weeklySets,
        range: activeTargets(goalProfileOf(template.id), experienceInUse()).hardSetsPerMusclePerWeek,
      });
    },
    applyPlanAdvice({ slotId, to }) {
      findExerciseSlot(slotId);
      db.update(schema.exerciseSlots).set({ sets: to }).where(eq(schema.exerciseSlots.id, slotId)).run();
    },
    getDefaultRestSeconds() {
      return settingsRow()?.defaultRestSeconds ?? DEFAULT_REST_SECONDS;
    },
    setDefaultRestSeconds(seconds) {
      if (!Number.isInteger(seconds) || seconds < 0) throw new RangeError("the default rest must be whole seconds from 0");
      saveSettings({ defaultRestSeconds: seconds });
    },
    getRestSettings() {
      const row = settingsRow();
      return {
        adaptRest: row?.adaptRest ?? DEFAULT_REST_SETTINGS.adaptRest,
        restVibration: row?.restVibration ?? DEFAULT_REST_SETTINGS.restVibration,
        restSound: row?.restSound ?? DEFAULT_REST_SETTINGS.restSound,
      };
    },
    setRestSettings(changes) {
      saveSettings(changes);
    },
  };
}
