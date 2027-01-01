import { and, asc, desc, eq, exists, ne, gte, inArray, isNotNull, isNull, lt, max, or, sql, type SQL } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type { LoadType, MovementPattern } from "../domain/exercise-enrichment";
import { cardioLogProblems, type CardioLogInput } from "../domain/cardio-log";
import type { ExercisePerformance } from "../domain/personal-records";
import type { SourceRow } from "../domain/import-source";
import { presetSettings, type GymProfileSettings } from "../domain/gym-profile";
import { isSessionEffort, type SessionEffort } from "../domain/plan-advice";
import { isHardSet, suggestProgression, type ProgressionSuggestion } from "../domain/progression";
import type { Rest } from "../domain/rest-timer";
import { rirAimOf, type RirAim } from "../domain/set-guidance";
import { setLogProblems, type SetLogInput } from "../domain/set-log";
import { joinSuperset, orderKeeping, supersetsStayTogether } from "../domain/superset";
import type { Kg, Km, WeightUnit } from "../domain/units";
import type { TrainingExperience } from "../domain/goal-profile-targets";
import type { GoalProfile } from "../domain/program";
import { isExpectedMinutes } from "../domain/session-length";
import { bodyWeightShareOf, movedBodyWeightKg } from "../domain/body-weight-share";
import { followLoadType, measured, measureFor, type Measure, type SetPrescription } from "../domain/set-prescription";
import { randomUuid } from "./ids";
import { builtOnce } from "./prepared";
import * as schema from "./schema";
import type { SessionExerciseStatus } from "./schema";

type Database = BaseSQLiteDatabase<"sync", unknown, typeof schema>;

/** One performed set, as saved when it was recorded. */
export type SetLog = SetLogInput & SavedSetLog;

/** What a Set Log holds once saved, beside what was entered. */
interface SavedSetLog {
  id: string;
  /** Its place in its Session Exercise's set table, from 0: the order Set Logs read in, whenever each was recorded. */
  place: number;
  /** What the user noted about the set; null when nothing. */
  note: string | null;
  /** Epoch milliseconds. */
  recordedAt: number;
  /** Where an imported one stood in its export; absent for one recorded in the app. */
  source?: SourceRow;
}

/** A deleted Set Log, whole, as `restoreSetLog` takes it to put it back. */
export type DeletedSetLog = Readonly<typeof schema.setLogs.$inferSelect>;

/** A Session Exercise taken out of its Session, whole with its Set Logs, as `restoreSessionExercise` takes it to put it back. */
interface RemovedSessionExercise {
  readonly exercise: Readonly<typeof schema.sessionExercises.$inferSelect>;
  readonly setLogs: readonly DeletedSetLog[];
  /** The ids of the Session's Exercises as they stood, this one among them: what says where it was. */
  readonly order: readonly string[];
}

/** A deleted Cardio Log, whole, as `restoreCardioLog` takes it to put it back. */
export type DeletedCardioLog = Readonly<typeof schema.cardioLogs.$inferSelect>;

/** A cardio Exercise performed in a Session: duration, optional distance in km and intensity. */
export interface CardioLog extends CardioLogInput {
  id: string;
  exerciseId: string;
  /** The Exercise's current name; null if the Exercise no longer exists. */
  exerciseName: string | null;
  /** Epoch milliseconds. */
  recordedAt: number;
  /** Where an imported one stood in its export; absent for one recorded in the app. */
  source?: SourceRow;
}

/** One Exercise performed in a Session, with its Set Logs in the order of its set table. */
export interface SessionExercise {
  id: string;
  exerciseId: string;
  /** The Exercise's current name; null if the Exercise no longer exists. */
  exerciseName: string | null;
  /** The Exercise's Load Type when it was added to the Session. */
  loadType: LoadType;
  /** What its Set Logs count. */
  measure: Measure;
  /** The part of the body weight a rep of the Exercise moves, as it is known now. */
  bodyWeightShare: number;
  /** Whether the Exercise was unilateral when it was added: its Set Logs are then per side. */
  unilateral: boolean;
  /** The Superset it is in, shared with its adjacent neighbours in it; null for a single Exercise. */
  supersetId: string | null;
  /** Still to be performed, skipped, or swapped for another Exercise. Skipped and swapped-out ones stay, with their Set Logs. */
  status: SessionExerciseStatus;
  /**
   * The Exercise Slot it was copied from, by id only, as recorded: null for an Exercise added freestyle and for a
   * Session from before slots were recorded whose slot the migration could not tell from its neighbours. The slot may
   * be gone since; `canUpdateExerciseSlot` says whether a swap can still update it.
   */
  exerciseSlotId: string | null;
  /** The Exercise Slot's Set Prescription when the Session started; null for an Exercise added freestyle. */
  prescription: SetPrescription | null;
  setLogs: SetLog[];
}

/** One training occasion: what was performed, with a reference to the Workout Template it followed. */
export interface Session {
  id: string;
  /** The Workout Template it followed, by id only; null for a freestyle Session. */
  workoutTemplateId: string | null;
  /** The Workout Template's name when the Session started, or "Freestyle". */
  title: string;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Epoch milliseconds; null while the Session is unfinished. */
  endedAt: number | null;
  /** The Rest Timer's rest, running or over; null when it is idle. */
  rest: Rest | null;
  /** How hard the whole Session was, as the user answered; null while not answered. */
  effort: SessionEffort | null;
  /** How long the user expects it to take, in minutes; null to go by its sets. */
  expectedMinutes: number | null;
  exercises: SessionExercise[];
  /** Its Cardio Logs in the order they were added, whether it followed a Workout Template or is freestyle. */
  cardioLogs: CardioLog[];
}

/** A Cardio Log as entered, for a cardio Exercise. */
type CardioLogEntry = CardioLogInput & { exerciseId: string };

/** A Hard Set of an earlier Session, with the Load Type it was performed under, which may differ from the Exercise's now. */
export type PreviousSet = SetLog & { loadType: LoadType };

/** What an Exercise last did: the Hard Sets of the most recent finished Session it was performed in. */
export interface PreviousPerformance {
  sessionId: string;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Its Hard Sets (no warm-ups), row by row in the order the rows were added, each row's in the order of its set table. */
  sets: PreviousSet[];
}

/** An Exercise's last performance in any finished Session. */
interface LastPerformance extends PreviousPerformance {
  exerciseId: string;
}

/** `Omit` of each member of a union on its own, so each keeps what its discriminant says of its other properties. */
type OmitEach<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * A Set Log as entered; its side is for a unilateral Exercise only. It says what `amount` counts, so that a distance is `Km`; that
 * must be what the Session Exercise's Load Type counts, or, editing, what the Set Log already counts.
 * An edit that names no note keeps the one saved.
 */
export type SetLogEntry = OmitEach<SetLogInput, "side"> & { side?: SetLogInput["side"]; note?: string | null };

export interface SessionApi {
  /**
   * Starts a Session from a Workout Template (copying its Exercise Slots) or freestyle without one,
   * optionally making `gymProfileId` the active Gym Profile first. Only one Session can be unfinished.
   */
  startSession(options?: { workoutTemplateId?: string | null; gymProfileId?: number | undefined }): Session;
  getSession(id: string): Session | null;
  /** The Session started but not yet finished, to resume; null when there is none. */
  getUnfinishedSession(): Session | null;
  /** Appends an Exercise to an unfinished Session, without a Set Prescription; never an Excluded Exercise. */
  addSessionExercise(sessionId: string, exerciseId: string): SessionExercise;
  /**
   * Replaces an active Exercise for the rest of the Session with another, never an Excluded one: the new Session
   * Exercise takes its place, Superset and Set Prescription (starting again from the Goal Profile when the new
   * Exercise counts a different measure), and the old one is marked swapped and keeps its Set Logs. With
   * `updateWorkoutTemplate` it also rewrites the Exercise Slot's Exercise, keeping the slot's Set Prescription; an
   * Exercise with no live `exerciseSlotId` (added freestyle, or its slot gone) is rejected, never changed in the Session alone.
   */
  swapSessionExercise(sessionExerciseId: string, exerciseId: string, options?: { updateWorkoutTemplate?: boolean }): SessionExercise;
  /**
   * Whether `swapSessionExercise` can update the Workout Template for this Exercise: its Exercise Slot is recorded and
   * still exists (it goes with its Workout Template and Program). What the swap screen offers and what the swap
   * accepts are both decided here.
   */
  canUpdateExerciseSlot(sessionExerciseId: string): boolean;
  /** Marks an active Exercise skipped; it stays in the Session with any Set Logs already recorded. */
  skipSessionExercise(sessionExerciseId: string): void;
  /**
   * Takes an Exercise, whatever its status, out of an unfinished Session with its Set Logs, and returns it for
   * `restoreSessionExercise`. Its Workout Template keeps its Exercise Slot.
   */
  removeSessionExercise(sessionExerciseId: string): RemovedSessionExercise;
  /**
   * Puts a removed Exercise back into its still unfinished Session with its Set Logs: where it stood, and in its Superset where
   * that is still one, wherever it was moved to meanwhile.
   */
  restoreSessionExercise(removed: RemovedSessionExercise): void;
  /** Sets how long an unfinished Session is expected to take, in minutes, or null to go by its sets; its Workout Template keeps its own. */
  setSessionMinutes(sessionId: string, minutes: number | null): void;
  /** Plans another number of sets for a Session Exercise with a Set Prescription, in this Session alone. */
  setPlannedSets(sessionExerciseId: string, sets: number): void;
  /**
   * Makes a skipped Exercise of an unfinished Session active again, with its Set Logs, in the place it kept; where its Superset was
   * moved away meanwhile, behind that.
   */
  unskipSessionExercise(sessionExerciseId: string): void;
  /**
   * Puts the Session's active Exercises in `orderedIds`, which must hold each exactly once and keep each Superset's
   * Exercises adjacent; skipped and swapped-out Exercises keep their places among the others.
   */
  reorderSessionExercises(sessionId: string, orderedIds: string[]): void;
  /** Has two active Exercises of an unfinished Session done back to back: the second moves behind the first, into its Superset. */
  joinSessionSuperset(sessionExerciseId: string, otherId: string): void;
  /** Has the Exercises of a Session's Superset done one after the other again, in the order they stand. */
  splitSessionSuperset(sessionId: string, supersetId: string): void;
  /** Saves a Set Log at once, after the Session Exercise's others; only while its Session is unfinished and the Exercise active. */
  recordSetLog(sessionExerciseId: string, entry: SetLogEntry, recordedAt?: number): SetLog;
  /** Stores the Rest Timer's rest, or null for none, so resuming the Session shows the right remaining time; only while it is unfinished. */
  setRest(sessionId: string, rest: Rest | null): void;
  /** Saves a Cardio Log at once, after the Session's others; for a cardio Exercise, only while the Session is unfinished. */
  addCardioLog(sessionId: string, entry: CardioLogEntry): CardioLog;
  /** Replaces what a Cardio Log says, in a finished Session too; its place and time stay. */
  updateCardioLog(id: string, entry: CardioLogEntry): void;
  /** Deletes one Cardio Log, in a finished Session too, and returns it for `restoreCardioLog`. */
  deleteCardioLog(id: string): DeletedCardioLog;
  /** Puts a deleted Cardio Log back as it was; its Session must still exist. */
  restoreCardioLog(deleted: DeletedCardioLog): void;
  /**
   * The Session Exercise's Exercise as last performed, before its own Session: the Hard Sets of every row of it in the most
   * recent finished Session with any, as they were recorded under their own Load Type; null the first time. Derived from history
   * on every call.
   */
  getPreviousPerformance(sessionExerciseId: string): PreviousPerformance | null;
  /**
   * Every Exercise with a Hard Set in a finished Session, the last done first, with the Hard Sets of its last Session. They are as
   * recorded, each under the Load Type it was logged with: for showing, never for a suggestion.
   */
  listLastPerformances(): LastPerformance[];
  /** The last Cardio Log of each Exercise that has one, newest first; the unfinished Session's count too. */
  listLastCardioLogs(): CardioLog[];
  /**
   * The Progression Suggestion for the Session Exercise by Double Progression from its previous performance at its current
   * Load Type (the most recent finished Session with Hard Sets of that Load Type), its Set Prescription and the active Gym
   * Profile; null the first time, or when it has never been performed at this Load Type. Derived on every call, never stored,
   * so editing a past Session changes it.
   */
  getProgressionSuggestion(sessionExerciseId: string): ProgressionSuggestion | null;
  /**
   * Every finished Session's Set Logs and Cardio Log distances of an Exercise, oldest first: what Personal Records and the
   * Estimated 1RM over time are derived from. One entry per Session Exercise with any Set Log, under the Load Type its sets were
   * logged with, and one per Session with a Cardio Log distance. A Cardio Log keeps no Load Type, so its distance is there only
   * while the Exercise is a distance one.
   */
  getExerciseHistory(exerciseId: string): ExercisePerformance[];
  /** Stamps the Session's end time; Next Up then follows its Workout Template. */
  finishSession(id: string): void;
  /** Saves how hard a finished Session was, or null to take the answer back. */
  setSessionEffort(id: string, effort: SessionEffort | null): void;
  /**
   * The RIR the Session Exercise's sets are to end with: its Set Prescription's, else from the Goal Profile's range; null for an
   * Exercise added freestyle.
   */
  getRirAim(sessionExerciseId: string): RirAim | null;
  /** Deletes an unfinished Session with its Set Logs and Cardio Logs. */
  discardSession(id: string): void;
  /**
   * Finished Sessions, newest first; with `range` only those that started from `from` (inclusive) up to `before` (exclusive),
   * so that a read of one week hydrates that week's Sessions and no others, and at most `limit` of them, after the newest `skip`.
   * A caller that already built the Exercise library passes it as `library`, so that it is not built again.
   */
  listSessions(
    range?: { from?: number; before?: number; limit?: number; skip?: number },
    library?: ReturnType<SessionDependencies["exercises"]>,
  ): Session[];
  /** The latest finished Session of the same Workout Template that started before this one; null for the first, and for a freestyle or unknown Session. */
  getPreviousSession(id: string): Session | null;
  /** Replaces a Set Log's values, in a finished Session too; its measure, place and time stay, and its side may change. */
  updateSetLog(id: string, entry: SetLogEntry): SetLog;
  /** Keeps where Set Logs now stand in their set tables. Only their order changes, never when they were recorded. */
  placeSetLogs(places: readonly { id: string; place: number }[]): void;
  /** Deletes one Set Log, in a finished Session too, and returns it for `restoreSetLog`. */
  deleteSetLog(id: string): DeletedSetLog;
  /** Puts a deleted Set Log back as it was, in its place; its Session Exercise must still exist. */
  restoreSetLog(deleted: DeletedSetLog): void;
  /** Deletes a Session, finished or not, with its Exercises, Set Logs and Cardio Logs. */
  deleteSession(id: string): void;
}

interface SessionLibraryExercise {
  id: string;
  name: string;
  requiredEquipment: string[];
  loadType: LoadType;
  unilateral: boolean;
  bodyWeightShare?: number;
  movementPattern: MovementPattern;
  excluded: boolean;
}

/** What the Session module needs from the rest of the app data API. */
export interface SessionDependencies {
  /** The Exercise library; with `only`, just those of it, which builds no others. */
  exercises(only?: ReadonlySet<string>): SessionLibraryExercise[];
  /** One Exercise by its id, without building the whole library; nothing when it does not exist. */
  exercise(id: string): SessionLibraryExercise | undefined;
  /** The active Gym Profile's settings; null when there is none. */
  activeGymProfile(): GymProfileSettings | null;
  /** The unit loads are shown in. */
  weightUnit(): WeightUnit;
  /** A Workout Template's name and its Exercise Slots in order, with their current Set Prescriptions; throws for an unknown template. */
  workoutTemplate(id: string): {
    name: string;
    expectedMinutes: number | null;
    slots: (SetPrescription & {
      id: string;
      exerciseId: string;
      loadType: LoadType | null;
      prescribedFor: LoadType;
      supersetId: string | null;
    })[];
  };
  setActiveGymProfile(id: number): void;
  /** Whether an Exercise Slot still exists; it goes with its Workout Template and Program. */
  exerciseSlotExists(slotId: string): boolean;
  /**
   * Points an Exercise Slot at another Exercise, keeping its Set Prescription; false when the slot no longer exists.
   * Runs inside the caller's transaction.
   */
  replaceSlotExercise(slotId: string, exerciseId: string): boolean;
  /** The Goal Profile behind a Workout Template's Set Prescriptions; null for no template, or when it or its Program is gone. */
  goalProfileOf(workoutTemplateId: string | null): GoalProfile | null;
  /** The Training Experience the Goal Profile's targets are read for, as it is now. */
  trainingExperience(): TrainingExperience;
  /** Reads the Weigh-ins once, and gives the body weight on the day of any time; null before the first Weigh-in. */
  bodyWeightByDay(): (time: number) => Kg | null;
}

const restColumns = (rest: Rest | null) => ({
  restStartedAt: rest?.startedAt ?? null,
  restEndsAt: rest?.endsAt ?? null,
  restReason: rest?.reason ?? null,
  restPausedAt: rest?.pausedAt ?? null,
});

/** A note as saved: trimmed, and null when nothing is left. */
const noteOf = (note: string | null) => note?.trim() || null;

const prescriptionOf = ({ sets, measure, min, max: top, rir, restSeconds, loadKg }: SetPrescription): SetPrescription => ({
  sets,
  ...measured(measure, { min, max: top }),
  rir,
  restSeconds,
  loadKg,
});

/** An entry counts what it is written as, so reps or seconds are never stored as a distance, nor the other way round. */
function assertCounts(entry: SetLogEntry, measure: Measure) {
  if (entry.measure !== measure) throw new RangeError(`invalid Set Log: it counts ${measure}, not ${entry.measure}`);
}

/** A stored log's place in the export it was imported from; nothing for one recorded in the app. */
const sourceOf = ({ sourceOrdinal, sourceSupersetId }: { sourceOrdinal: number | null; sourceSupersetId: string | null }) =>
  sourceOrdinal === null ? {} : { source: { ordinal: sourceOrdinal, supersetId: sourceSupersetId } };

export function createSessionApi(db: Database, deps: SessionDependencies, now: () => number = () => Date.now()): SessionApi {
  const toSetLog = (row: typeof schema.setLogs.$inferSelect): SetLog => {
    const { id, position: place, setType, measure, amount, loadKg, rir, side, note, recordedAt } = row;
    return { id, place, setType, ...measured(measure, { amount }), loadKg, rir, side, note, recordedAt, ...sourceOf(row) };
  };
  const toCardioLog = (row: typeof schema.cardioLogs.$inferSelect, names: ReadonlyMap<string, string>): CardioLog => {
    const { id, exerciseId, durationSeconds, distanceKm, intensity, recordedAt } = row;
    return {
      id,
      exerciseId,
      exerciseName: names.get(exerciseId) ?? null,
      durationSeconds,
      distanceKm,
      intensity,
      recordedAt,
      ...sourceOf(row),
    };
  };
  /**
   * The Exercise Slot a Session Exercise can still update, or null: the one place that decides it, for what the swap
   * screen offers and for what a swap writes. The recorded link counts while its slot exists (deleting the slot, its
   * Workout Template or its Program removes it); Sessions from before slots were recorded were linked by the
   * migration, only where the template had exactly one slot for the Exercise.
   */
  const liveSlotId = ({ exerciseSlotId }: { exerciseSlotId: string | null }) =>
    exerciseSlotId !== null && deps.exerciseSlotExists(exerciseSlotId) ? exerciseSlotId : null;
  /**
   * Whether a Session Exercise's Set Logs are per side: as recorded, or, for one from before that was recorded (null),
   * as the Exercise is now; not for an Exercise that no longer exists. What the Session shows and what a Set Log is
   * checked against are both decided here.
   */
  const isUnilateral = (row: { unilateral: boolean | null; exerciseId: string }, exercises?: ReturnType<typeof deps.exercises>) =>
    row.unilateral ?? (exercises ? exercises.find((e) => e.id === row.exerciseId) : deps.exercise(row.exerciseId))?.unilateral ?? false;
  const byKey = <T>(rows: readonly T[], keyOf: (row: T) => string) => {
    const groups = new Map<string, T[]>();
    for (const row of rows) {
      const group = groups.get(keyOf(row));
      if (group) group.push(row);
      else groups.set(keyOf(row), [row]);
    }
    return groups;
  };
  /**
   * The Sessions `which` picks, hydrated. Each table is read once, however many Sessions there are: a query per Session adds up
   * to a second over years of history. The Exercises are read once by the caller for the same reason.
   */
  const sessionReads = (which: SQL | undefined, { limit = -1, skip = 0 } = {}) => {
    // Newest first; Sessions that started in the same millisecond keep the order they were saved in, latest first.
    const newestFirst = [desc(schema.sessions.startedAt), desc(sql`rowid`)];
    const sessions = db
      .select()
      .from(schema.sessions)
      .where(which)
      .orderBy(...newestFirst)
      // To SQLite a negative limit is none.
      .limit(limit)
      .offset(skip)
      .prepare();
    const sessionIds = db
      .select({ id: schema.sessions.id })
      .from(schema.sessions)
      .where(which)
      .orderBy(...newestFirst)
      .limit(limit)
      .offset(skip);
    const exercises = db
      .select()
      .from(schema.sessionExercises)
      .where(inArray(schema.sessionExercises.sessionId, sessionIds))
      .orderBy(asc(schema.sessionExercises.position))
      .prepare();
    const setLogs = db
      .select()
      .from(schema.setLogs)
      .where(
        inArray(
          schema.setLogs.sessionExerciseId,
          db
            .select({ id: schema.sessionExercises.id })
            .from(schema.sessionExercises)
            .where(inArray(schema.sessionExercises.sessionId, sessionIds)),
        ),
      )
      .orderBy(asc(schema.setLogs.position))
      .prepare();
    const cardioLogs = db
      .select()
      .from(schema.cardioLogs)
      .where(inArray(schema.cardioLogs.sessionId, sessionIds))
      .orderBy(asc(schema.cardioLogs.position))
      .prepare();
    return { sessions, exercises, setLogs, cardioLogs };
  };
  const hydrate = (reads: ReturnType<typeof sessionReads>, values: { id?: string } = {}, library?: SessionLibraryExercise[]): Session[] => {
    const sessionRows = reads.sessions.all(values);
    if (sessionRows.length === 0) return [];
    const exerciseRows = reads.exercises.all(values);
    const logRows = reads.setLogs.all(values);
    const cardioRows = reads.cardioLogs.all(values);
    // Only the Exercises that were done: the library holds hundreds, and a Session is read again after every set.
    const exercises = library ?? deps.exercises(new Set([...exerciseRows, ...cardioRows].map((row) => row.exerciseId)));
    const names = new Map(exercises.map((e) => [e.id, e.name]));
    const shares = new Map(exercises.map((e) => [e.id, bodyWeightShareOf(e)]));
    const exercisesOf = byKey(exerciseRows, (e) => e.sessionId);
    const logsOf = byKey(logRows, (l) => l.sessionExerciseId);
    const cardioOf = byKey(cardioRows, (c) => c.sessionId);
    return sessionRows.map((row) => ({
      id: row.id,
      workoutTemplateId: row.workoutTemplateId,
      title: row.title,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      // A rest from before its start was recorded is shown from its end alone.
      rest:
        row.restEndsAt === null
          ? null
          : {
              startedAt: row.restStartedAt ?? row.restEndsAt,
              endsAt: row.restEndsAt,
              reason: row.restReason,
              ...(row.restPausedAt !== null && { pausedAt: row.restPausedAt }),
            },
      effort: row.effort,
      expectedMinutes: row.expectedMinutes,
      exercises: (exercisesOf.get(row.id) ?? []).map((e) => ({
        id: e.id,
        exerciseId: e.exerciseId,
        exerciseName: names.get(e.exerciseId) ?? null,
        loadType: e.loadType,
        measure: measureFor(e.loadType),
        // Of an Exercise that is gone nothing says how much it moved: all, as it was counted before.
        bodyWeightShare: shares.get(e.exerciseId) ?? 1,
        unilateral: isUnilateral(e, exercises),
        supersetId: e.supersetId,
        status: e.status,
        exerciseSlotId: e.exerciseSlotId,
        prescription: e.prescription,
        setLogs: (logsOf.get(e.id) ?? []).map(toSetLog),
      })),
      cardioLogs: (cardioOf.get(row.id) ?? []).map((log) => toCardioLog(log, names)),
    }));
  };
  const givenId = sql.placeholder("id");
  const oneSession = builtOnce(() => sessionReads(eq(schema.sessions.id, givenId)));
  const unfinishedSession = builtOnce(() => sessionReads(isNull(schema.sessions.endedAt)));
  const sessionById = builtOnce(() => db.select().from(schema.sessions).where(eq(schema.sessions.id, givenId)).prepare());
  const sessionExerciseById = builtOnce(() =>
    db.select().from(schema.sessionExercises).where(eq(schema.sessionExercises.id, givenId)).prepare(),
  );
  const setLogsOf = builtOnce(() =>
    db.select().from(schema.setLogs).where(eq(schema.setLogs.sessionExerciseId, givenId)).orderBy(asc(schema.setLogs.position)).prepare(),
  );
  const sessionRow = (id: string) => sessionById().get({ id });
  const getSession = (id: string) => hydrate(oneSession(), { id })[0] ?? null;
  const findUnfinished = (id: string) => {
    const row = sessionRow(id);
    if (!row) throw new RangeError(`no Session ${id}`);
    if (row.endedAt !== null) throw new RangeError(`Session ${id} is finished`);
    return row;
  };
  const findSessionExercise = (id: string) => {
    const row = sessionExerciseById().get({ id });
    if (!row) throw new RangeError(`no Session Exercise ${id}`);
    return row;
  };
  const rirAim = ({ prescription, sessionId }: ReturnType<typeof findSessionExercise>) =>
    prescription && rirAimOf(prescription, deps.goalProfileOf(sessionRow(sessionId)?.workoutTemplateId ?? null), deps.trainingExperience());
  /**
   * The Hard Sets of the most recent finished Session before the Session Exercise's own that has any of the Exercise's rows, with
   * every row of the Exercise in it read in the order the rows were added. With `loadType`, only the rows of that Load Type count,
   * since another Load Type's amounts and loads mean something else.
   */
  const previousPerformance = (sessionExerciseId: string, loadType?: LoadType): PreviousPerformance | null => {
    const own = findSessionExercise(sessionExerciseId);
    const ownSession = sessionRow(own.sessionId)!;
    const rows = db
      .select({
        id: schema.sessionExercises.id,
        loadType: schema.sessionExercises.loadType,
        sessionId: schema.sessions.id,
        startedAt: schema.sessions.startedAt,
      })
      .from(schema.sessionExercises)
      .innerJoin(schema.sessions, eq(schema.sessions.id, schema.sessionExercises.sessionId))
      .where(
        and(
          eq(schema.sessionExercises.exerciseId, own.exerciseId),
          isNotNull(schema.sessions.endedAt),
          lt(schema.sessions.startedAt, ownSession.startedAt),
        ),
      )
      .orderBy(
        desc(schema.sessions.startedAt),
        desc(schema.sessions.endedAt),
        desc(schema.sessions.id),
        asc(schema.sessionExercises.position),
      )
      .all()
      .filter((row) => loadType === undefined || row.loadType === loadType);
    // Sessions newest first, each with its rows in the order they were added.
    const sessions = new Map<string, typeof rows>();
    for (const row of rows) sessions.set(row.sessionId, [...(sessions.get(row.sessionId) ?? []), row]);
    for (const [sessionId, sessionRows] of sessions) {
      const sets = sessionRows.flatMap((row) =>
        setLogsOf()
          .all({ id: row.id })
          .filter(isHardSet)
          .map((log) => ({ ...toSetLog(log), loadType: row.loadType })),
      );
      const first = sessionRows[0];
      if (first !== undefined && sets.length > 0) return { sessionId, startedAt: first.startedAt, sets };
    }
    return null;
  };
  /** An active Session Exercise of an unfinished Session. */
  const findActive = (id: string) => {
    const row = findSessionExercise(id);
    findUnfinished(row.sessionId);
    if (row.status !== "active") throw new RangeError(`Session Exercise ${id} is not active: it was ${row.status}`);
    return row;
  };
  /** All rows of a Session's Exercises, in order. */
  const exerciseRows = (sessionId: string) =>
    db
      .select()
      .from(schema.sessionExercises)
      .where(eq(schema.sessionExercises.sessionId, sessionId))
      .orderBy(asc(schema.sessionExercises.position))
      .all();
  /** The active Exercises among `rows` take the active places in the order `activeIds`; the others stay put. */
  const placeActive = (rows: ReturnType<typeof exerciseRows>, activeIds: readonly string[], tx: Pick<typeof db, "update">) => {
    let next = 0;
    const order = rows.map((r) => (r.status === "active" ? (activeIds[next++] ?? r.id) : r.id));
    for (const [position, id] of order.entries()) {
      tx.update(schema.sessionExercises).set({ position }).where(eq(schema.sessionExercises.id, id)).run();
    }
  };
  const findSetLog = (id: string) => {
    const log = db.select().from(schema.setLogs).where(eq(schema.setLogs.id, id)).get();
    if (!log) throw new RangeError(`no Set Log ${id}`);
    return { log, exercise: findSessionExercise(log.sessionExerciseId) };
  };
  const findCardioLog = (id: string) => {
    const log = db.select().from(schema.cardioLogs).where(eq(schema.cardioLogs.id, id)).get();
    if (!log) throw new RangeError(`no Cardio Log ${id}`);
    return log;
  };
  const findCardioExercise = (id: string) => {
    const exercise = deps.exercise(id);
    if (!exercise) throw new RangeError(`no Exercise ${id}`);
    if (exercise.excluded) throw new RangeError(`an Excluded Exercise is never added: ${id}`);
    if (exercise.movementPattern !== "cardio") throw new RangeError(`not a cardio Exercise: ${id}`);
    return exercise;
  };
  const validCardio = ({ durationSeconds, distanceKm, intensity }: CardioLogInput): CardioLogInput => {
    const input = { durationSeconds, distanceKm, intensity };
    const problems = cardioLogProblems(input);
    if (problems.length > 0) throw new RangeError(`invalid Cardio Log: ${problems.join(", ")}`);
    return input;
  };
  const removeSession = (id: string) =>
    db.transaction((tx) => {
      const exerciseIds = tx
        .select({ id: schema.sessionExercises.id })
        .from(schema.sessionExercises)
        .where(eq(schema.sessionExercises.sessionId, id))
        .all()
        .map((e) => e.id);
      if (exerciseIds.length > 0) tx.delete(schema.setLogs).where(inArray(schema.setLogs.sessionExerciseId, exerciseIds)).run();
      tx.delete(schema.sessionExercises).where(eq(schema.sessionExercises.sessionId, id)).run();
      tx.delete(schema.cardioLogs).where(eq(schema.cardioLogs.sessionId, id)).run();
      tx.delete(schema.sessions).where(eq(schema.sessions.id, id)).run();
    });
  const unfinishedRow = () => db.select().from(schema.sessions).where(isNull(schema.sessions.endedAt)).get();

  return {
    startSession({ workoutTemplateId = null, gymProfileId } = {}) {
      if (unfinishedRow()) throw new RangeError("a Session is already unfinished; resume or discard it first");
      const template = workoutTemplateId === null ? null : deps.workoutTemplate(workoutTemplateId);
      if (gymProfileId !== undefined) deps.setActiveGymProfile(gymProfileId);
      const id = randomUuid();
      const unilateral = new Set(
        deps
          .exercises()
          .filter((e) => e.unilateral)
          .map((e) => e.id),
      );
      db.transaction((tx) => {
        tx.insert(schema.sessions)
          .values({
            id,
            workoutTemplateId,
            title: template?.name ?? "Freestyle",
            startedAt: now(),
            expectedMinutes: template?.expectedMinutes ?? null,
          })
          .run();
        for (const [position, slot] of (template?.slots ?? []).entries()) {
          tx.insert(schema.sessionExercises)
            .values({
              id: randomUuid(),
              sessionId: id,
              position,
              exerciseId: slot.exerciseId,
              loadType: slot.loadType ?? slot.prescribedFor,
              unilateral: unilateral.has(slot.exerciseId),
              supersetId: slot.supersetId,
              exerciseSlotId: slot.id,
              prescription: prescriptionOf(slot),
            })
            .run();
        }
      });
      return getSession(id)!;
    },
    getSession,
    getUnfinishedSession() {
      return hydrate(unfinishedSession())[0] ?? null;
    },
    addSessionExercise(sessionId, exerciseId) {
      findUnfinished(sessionId);
      const exercise = deps.exercises().find((e) => e.id === exerciseId);
      if (!exercise) throw new RangeError(`no Exercise ${exerciseId}`);
      if (exercise.excluded) throw new RangeError(`an Excluded Exercise is never added: ${exerciseId}`);
      const last = db
        .select({ position: max(schema.sessionExercises.position) })
        .from(schema.sessionExercises)
        .where(eq(schema.sessionExercises.sessionId, sessionId))
        .get();
      const id = randomUuid();
      db.insert(schema.sessionExercises)
        .values({
          id,
          sessionId,
          position: (last?.position ?? -1) + 1,
          exerciseId,
          loadType: exercise.loadType,
          unilateral: exercise.unilateral,
          prescription: null,
        })
        .run();
      return getSession(sessionId)!.exercises.find((e) => e.id === id)!;
    },
    swapSessionExercise(sessionExerciseId, exerciseId, { updateWorkoutTemplate = false } = {}) {
      const old = findActive(sessionExerciseId);
      const exercise = deps.exercises().find((e) => e.id === exerciseId);
      if (!exercise) throw new RangeError(`no Exercise ${exerciseId}`);
      if (exercise.excluded) throw new RangeError(`an Excluded Exercise is never swapped in: ${exerciseId}`);
      if (exerciseId === old.exerciseId) throw new RangeError(`cannot swap an Exercise for the same Exercise: ${exerciseId}`);
      const slotId = liveSlotId(old);
      if (updateWorkoutTemplate && slotId === null) {
        throw new RangeError(`Session Exercise ${sessionExerciseId} has no Exercise Slot to update`);
      }
      const goal = deps.goalProfileOf(findUnfinished(old.sessionId).workoutTemplateId);
      const prescription =
        old.prescription === null
          ? null
          : followLoadType(old.prescription, old.loadType, exercise.loadType, goal, deps.trainingExperience());
      const id = randomUuid();
      db.transaction((tx) => {
        if (updateWorkoutTemplate && !deps.replaceSlotExercise(slotId!, exerciseId)) {
          throw new RangeError(`Session Exercise ${sessionExerciseId} has no Exercise Slot to update`);
        }
        const later = tx
          .select({ id: schema.sessionExercises.id, position: schema.sessionExercises.position })
          .from(schema.sessionExercises)
          .where(eq(schema.sessionExercises.sessionId, old.sessionId))
          .orderBy(desc(schema.sessionExercises.position))
          .all()
          .filter((e) => e.position > old.position);
        for (const { id: laterId, position } of later) {
          tx.update(schema.sessionExercises)
            .set({ position: position + 1 })
            .where(eq(schema.sessionExercises.id, laterId))
            .run();
        }
        tx.update(schema.sessionExercises).set({ status: "swapped" }).where(eq(schema.sessionExercises.id, old.id)).run();
        tx.insert(schema.sessionExercises)
          .values({
            id,
            sessionId: old.sessionId,
            position: old.position + 1,
            exerciseId,
            loadType: exercise.loadType,
            unilateral: exercise.unilateral,
            supersetId: old.supersetId,
            exerciseSlotId: old.exerciseSlotId,
            prescription,
          })
          .run();
      });
      return getSession(old.sessionId)!.exercises.find((e) => e.id === id)!;
    },
    canUpdateExerciseSlot: (sessionExerciseId) => liveSlotId(findSessionExercise(sessionExerciseId)) !== null,
    skipSessionExercise(sessionExerciseId) {
      findActive(sessionExerciseId);
      db.update(schema.sessionExercises).set({ status: "skipped" }).where(eq(schema.sessionExercises.id, sessionExerciseId)).run();
    },
    setSessionMinutes(sessionId, minutes) {
      findUnfinished(sessionId);
      if (minutes !== null && !isExpectedMinutes(minutes)) throw new RangeError(`cannot expect a Session of ${minutes} minutes`);
      db.update(schema.sessions).set({ expectedMinutes: minutes }).where(eq(schema.sessions.id, sessionId)).run();
    },
    setPlannedSets(sessionExerciseId, sets) {
      const { prescription } = findActive(sessionExerciseId);
      if (prescription === null || !Number.isInteger(sets) || sets < 1) throw new RangeError(`Cannot plan ${sets} sets`);
      db.update(schema.sessionExercises)
        .set({ prescription: { ...prescription, sets } })
        .where(eq(schema.sessionExercises.id, sessionExerciseId))
        .run();
    },
    unskipSessionExercise(sessionExerciseId) {
      const exercise = findSessionExercise(sessionExerciseId);
      findUnfinished(exercise.sessionId);
      if (exercise.status !== "skipped") throw new RangeError(`Session Exercise ${sessionExerciseId} is not skipped`);
      const rows = db
        .select()
        .from(schema.sessionExercises)
        .where(eq(schema.sessionExercises.sessionId, exercise.sessionId))
        .orderBy(asc(schema.sessionExercises.position))
        .all();
      const back = (list: typeof rows) => list.filter((r) => r.status === "active" || r.id === sessionExerciseId);
      let order = rows;
      if (!supersetsStayTogether(back(rows))) {
        order = rows.filter((r) => r.id !== sessionExerciseId);
        const last = order.findLastIndex((r) => r.status === "active" && r.supersetId === exercise.supersetId);
        order.splice(last + 1, 0, exercise);
      }
      db.transaction((tx) => {
        for (const [position, { id }] of order.entries()) {
          tx.update(schema.sessionExercises).set({ position }).where(eq(schema.sessionExercises.id, id)).run();
        }
        tx.update(schema.sessionExercises).set({ status: "active" }).where(eq(schema.sessionExercises.id, sessionExerciseId)).run();
      });
    },
    removeSessionExercise(sessionExerciseId) {
      const exercise = findSessionExercise(sessionExerciseId);
      findUnfinished(exercise.sessionId);
      const order = exerciseRows(exercise.sessionId).map((r) => r.id);
      return db.transaction((tx) => {
        const ofIt = eq(schema.setLogs.sessionExerciseId, sessionExerciseId);
        const setLogs = tx.select().from(schema.setLogs).where(ofIt).all();
        tx.delete(schema.setLogs).where(ofIt).run();
        tx.delete(schema.sessionExercises).where(eq(schema.sessionExercises.id, sessionExerciseId)).run();
        return { exercise, setLogs, order };
      });
    },
    restoreSessionExercise({ exercise, setLogs, order: stood }) {
      findUnfinished(exercise.sessionId);
      const rows = exerciseRows(exercise.sessionId);
      const byId = new Map([...rows, exercise].map((r) => [r.id, r]));
      // Where it stood among the others, by the Supersets they are in now.
      const order = orderKeeping(
        stood.flatMap((id) => byId.get(id) ?? []),
        exercise.id,
        rows.map((r) => r.id),
      );
      db.transaction((tx) => {
        tx.insert(schema.sessionExercises).values(exercise).run();
        for (const log of setLogs) tx.insert(schema.setLogs).values(log).run();
        for (const [position, id] of order.entries()) {
          tx.update(schema.sessionExercises).set({ position }).where(eq(schema.sessionExercises.id, id)).run();
        }
      });
    },
    reorderSessionExercises(sessionId, orderedIds) {
      findUnfinished(sessionId);
      const rows = exerciseRows(sessionId);
      const active = rows.filter((r) => r.status === "active");
      if (
        orderedIds.length !== active.length ||
        new Set(orderedIds).size !== active.length ||
        !active.every((r) => orderedIds.includes(r.id))
      ) {
        throw new RangeError("the Session's active Exercises must each be named exactly once");
      }
      const byId = new Map(active.map((r) => [r.id, r]));
      if (!supersetsStayTogether(orderedIds.flatMap((id) => byId.get(id) ?? []))) {
        throw new RangeError("a Superset's Exercises must stay adjacent");
      }
      db.transaction((tx) => placeActive(rows, orderedIds, tx));
    },
    joinSessionSuperset(sessionExerciseId, otherId) {
      const { sessionId } = findActive(sessionExerciseId);
      if (findActive(otherId).sessionId !== sessionId) throw new RangeError("a Superset's Exercises must be in one Session");
      const rows = exerciseRows(sessionId);
      const active = rows.filter((r) => r.status === "active");
      const { order, assignment } = joinSuperset(active, sessionExerciseId, otherId, randomUuid);
      db.transaction((tx) => {
        placeActive(rows, order, tx);
        for (const [id, supersetId] of assignment) {
          tx.update(schema.sessionExercises).set({ supersetId }).where(eq(schema.sessionExercises.id, id)).run();
        }
      });
    },
    splitSessionSuperset(sessionId, supersetId) {
      findUnfinished(sessionId);
      db.update(schema.sessionExercises)
        .set({ supersetId: null })
        .where(and(eq(schema.sessionExercises.sessionId, sessionId), eq(schema.sessionExercises.supersetId, supersetId)))
        .run();
    },
    recordSetLog(sessionExerciseId, entry, recordedAt = now()) {
      const exercise = findActive(sessionExerciseId);
      assertCounts(entry, measureFor(exercise.loadType));
      const { setType, measure, amount, loadKg, rir, side = null, note = null } = entry;
      const input: SetLogInput = { setType, ...measured(measure, { amount }), loadKg, rir, side };
      const unilateral = isUnilateral(exercise);
      const problems = setLogProblems(input, exercise.loadType, unilateral);
      if (problems.length > 0) throw new RangeError(`invalid Set Log: ${problems.join(", ")}`);
      const last = db
        .select({ position: max(schema.setLogs.position) })
        .from(schema.setLogs)
        .where(eq(schema.setLogs.sessionExerciseId, sessionExerciseId))
        .get();
      const row = db.transaction((tx) => {
        // The first set recorded settles it, so a later edit of the Exercise never changes how this one is logged.
        tx.update(schema.sessionExercises).set({ unilateral }).where(eq(schema.sessionExercises.id, sessionExerciseId)).run();
        return tx
          .insert(schema.setLogs)
          .values({
            ...input,
            note: noteOf(note),
            id: randomUuid(),
            sessionExerciseId,
            position: (last?.position ?? -1) + 1,
            recordedAt,
          })
          .returning()
          .get();
      });
      return toSetLog(row);
    },
    addCardioLog(sessionId, { exerciseId, ...entry }) {
      findUnfinished(sessionId);
      const exercise = findCardioExercise(exerciseId);
      const input = validCardio(entry);
      const last = db
        .select({ position: max(schema.cardioLogs.position) })
        .from(schema.cardioLogs)
        .where(eq(schema.cardioLogs.sessionId, sessionId))
        .get();
      const row = db
        .insert(schema.cardioLogs)
        .values({ ...input, id: randomUuid(), sessionId, exerciseId, position: (last?.position ?? -1) + 1, recordedAt: now() })
        .returning()
        .get();
      return { ...input, id: row.id, exerciseId, exerciseName: exercise.name, recordedAt: row.recordedAt };
    },
    updateCardioLog(id, { exerciseId, ...entry }) {
      const log = findCardioLog(id);
      // The one it has may have been excluded or changed since.
      if (exerciseId !== log.exerciseId) findCardioExercise(exerciseId);
      db.update(schema.cardioLogs)
        .set({ ...validCardio(entry), exerciseId })
        .where(eq(schema.cardioLogs.id, id))
        .run();
    },
    deleteCardioLog(id) {
      const log = findCardioLog(id);
      db.delete(schema.cardioLogs).where(eq(schema.cardioLogs.id, id)).run();
      return log;
    },
    restoreCardioLog(deleted) {
      if (!sessionRow(deleted.sessionId)) throw new RangeError(`no Session ${deleted.sessionId}`);
      db.insert(schema.cardioLogs).values(deleted).run();
    },
    getPreviousPerformance: (id) => previousPerformance(id),
    listLastPerformances() {
      const { sessionExercises, sessions, setLogs } = schema;
      const rows = db
        .select({
          id: sessionExercises.id,
          exerciseId: sessionExercises.exerciseId,
          loadType: sessionExercises.loadType,
          sessionId: sessions.id,
          startedAt: sessions.startedAt,
        })
        .from(sessionExercises)
        .innerJoin(sessions, eq(sessions.id, sessionExercises.sessionId))
        .where(
          and(
            isNotNull(sessions.endedAt),
            exists(
              db
                .select({ id: setLogs.id })
                .from(setLogs)
                .where(and(eq(setLogs.sessionExerciseId, sessionExercises.id), ne(setLogs.setType, "warm-up"))),
            ),
          ),
        )
        .orderBy(desc(sessions.startedAt), desc(sql`${sessions}.rowid`), asc(sessionExercises.position))
        .all();
      const last = new Map<string, LastPerformance>();
      const loadTypes = new Map<string, LoadType>();
      for (const { id, exerciseId, loadType, sessionId, startedAt } of rows) {
        const own = last.get(exerciseId) ?? { exerciseId, sessionId, startedAt, sets: [] };
        last.set(exerciseId, own);
        // Every row of the Exercise in that Session, and none of an earlier one.
        if (own.sessionId === sessionId) loadTypes.set(id, loadType);
      }
      const logs = db
        .select()
        .from(setLogs)
        .where(inArray(setLogs.sessionExerciseId, [...loadTypes.keys()]))
        .orderBy(asc(setLogs.position))
        .all();
      const logsOf = byKey(logs.filter(isHardSet), (log) => log.sessionExerciseId);
      for (const { id, exerciseId } of rows) {
        const loadType = loadTypes.get(id);
        if (loadType) last.get(exerciseId)!.sets.push(...(logsOf.get(id) ?? []).map((log) => ({ ...toSetLog(log), loadType })));
      }
      return [...last.values()];
    },
    listLastCardioLogs() {
      const names = new Map(deps.exercises().map((e) => [e.id, e.name]));
      const last = new Map<string, CardioLog>();
      for (const { log } of db
        .select({ log: schema.cardioLogs })
        .from(schema.cardioLogs)
        .innerJoin(schema.sessions, eq(schema.sessions.id, schema.cardioLogs.sessionId))
        .orderBy(desc(schema.sessions.startedAt), desc(sql`${schema.sessions}.rowid`), desc(schema.cardioLogs.position))
        .all()) {
        if (!last.has(log.exerciseId)) last.set(log.exerciseId, toCardioLog(log, names));
      }
      return [...last.values()];
    },
    getExerciseHistory(exerciseId) {
      const sessionOrder = sql<number>`${schema.sessions}.rowid`;
      const rows = db
        .select({
          exercise: { id: schema.sessionExercises.id, loadType: schema.sessionExercises.loadType },
          session: { id: schema.sessions.id, startedAt: schema.sessions.startedAt },
          log: schema.setLogs,
          order: sessionOrder,
        })
        .from(schema.setLogs)
        .innerJoin(schema.sessionExercises, eq(schema.sessionExercises.id, schema.setLogs.sessionExerciseId))
        .innerJoin(schema.sessions, eq(schema.sessions.id, schema.sessionExercises.sessionId))
        .where(
          and(
            // Names the Set Logs by their index; left to the join, SQLite reads every Set Log there is.
            inArray(
              schema.setLogs.sessionExerciseId,
              db
                .select({ id: schema.sessionExercises.id })
                .from(schema.sessionExercises)
                .where(eq(schema.sessionExercises.exerciseId, exerciseId)),
            ),
            isNotNull(schema.sessions.endedAt),
          ),
        )
        // The order of `listSessions`, reversed.
        .orderBy(asc(schema.sessions.startedAt), asc(sessionOrder), asc(schema.sessionExercises.position), asc(schema.setLogs.position))
        .all();
      // A Cardio Log keeps no Load Type of its own, so its distance counts while the Exercise is a distance one.
      const cardioRows =
        deps.exercise(exerciseId)?.loadType === "distance"
          ? db
              .select({
                session: { id: schema.sessions.id, startedAt: schema.sessions.startedAt },
                distanceKm: schema.cardioLogs.distanceKm,
                order: sessionOrder,
              })
              .from(schema.cardioLogs)
              .innerJoin(schema.sessions, eq(schema.sessions.id, schema.cardioLogs.sessionId))
              .where(
                and(
                  eq(schema.cardioLogs.exerciseId, exerciseId),
                  isNotNull(schema.cardioLogs.distanceKm),
                  isNotNull(schema.sessions.endedAt),
                ),
              )
              .orderBy(asc(schema.cardioLogs.position))
              .all()
          : [];
      type Performance = ExercisePerformance & { setLogs: SetLog[]; cardioDistancesKm?: Km[] };
      const performances = new Map<string, { order: number; performance: Performance }>();
      const bodyWeightOn = deps.bodyWeightByDay();
      const libraryExercise = deps.exercise(exerciseId);
      const bodyWeightShare = libraryExercise && bodyWeightShareOf(libraryExercise);
      const performanceOf = (key: string, session: { id: string; startedAt: number }, order: number, loadType: LoadType) => {
        const found = performances.get(key) ?? {
          order,
          performance: {
            sessionId: session.id,
            startedAt: session.startedAt,
            bodyWeightKg: movedBodyWeightKg(bodyWeightOn(session.startedAt), { bodyWeightShare }),
            loadType,
            setLogs: [],
          },
        };
        performances.set(key, found);
        return found.performance;
      };
      for (const { exercise, session, log, order } of rows) {
        performanceOf(exercise.id, session, order, exercise.loadType).setLogs.push(toSetLog(log));
      }
      for (const { session, distanceKm, order } of cardioRows) {
        const performance = performanceOf(`cardio:${session.id}`, session, order, "distance");
        (performance.cardioDistancesKm ??= []).push(distanceKm!);
      }
      return [...performances.values()]
        .sort((a, b) => a.performance.startedAt - b.performance.startedAt || a.order - b.order)
        .map((p) => p.performance);
    },
    getProgressionSuggestion(sessionExerciseId) {
      const own = findSessionExercise(sessionExerciseId);
      const previous = previousPerformance(sessionExerciseId, own.loadType);
      if (!previous) return null;
      return suggestProgression({
        loadType: own.loadType,
        requiredEquipment: deps.exercise(own.exerciseId)?.requiredEquipment ?? [],
        prescription: own.prescription && { ...own.prescription, rir: rirAim(own)?.most ?? null },
        previous: previous.sets,
        profile: deps.activeGymProfile() ?? presetSettings("blank"),
        unit: deps.weightUnit(),
      });
    },
    setRest(sessionId, rest) {
      findUnfinished(sessionId);
      db.update(schema.sessions).set(restColumns(rest)).where(eq(schema.sessions.id, sessionId)).run();
    },
    finishSession(id) {
      findUnfinished(id);
      db.transaction((tx) => {
        tx.update(schema.sessions)
          .set({ endedAt: now(), ...restColumns(null) })
          .where(eq(schema.sessions.id, id))
          .run();
        // Its push-back was for this once. A discarded Session leaves it, as the workout is still to do.
        const { workoutTemplateId } = schema.sessions;
        const followed = tx.select({ id: workoutTemplateId }).from(schema.sessions).where(eq(schema.sessions.id, id)).get()?.id;
        if (followed) tx.update(schema.workoutTemplates).set({ pushedBackTo: null }).where(eq(schema.workoutTemplates.id, followed)).run();
      });
    },
    setSessionEffort(id, effort) {
      const row = sessionRow(id);
      if (!row || row.endedAt === null) throw new RangeError(`no finished Session ${id}`);
      if (effort !== null && !isSessionEffort(effort)) throw new RangeError(`invalid Session Effort: ${String(effort)}`);
      db.update(schema.sessions).set({ effort }).where(eq(schema.sessions.id, id)).run();
    },
    getRirAim: (sessionExerciseId) => rirAim(findSessionExercise(sessionExerciseId)),
    discardSession(id) {
      findUnfinished(id);
      removeSession(id);
    },
    listSessions({ from, before, limit, skip } = {}, library) {
      const reads = sessionReads(
        and(
          isNotNull(schema.sessions.endedAt),
          from === undefined ? undefined : gte(schema.sessions.startedAt, from),
          before === undefined ? undefined : lt(schema.sessions.startedAt, before),
        ),
        { limit, skip },
      );
      return hydrate(reads, {}, library);
    },
    getPreviousSession(id) {
      const row = sessionRow(id);
      if (!row || row.workoutTemplateId === null) return null;
      // In the order of `listSessions`: of Sessions that started in the same millisecond, the one saved before a finished one. An
      // unfinished one is not listed, so any of them is before it.
      const sameInstant = and(
        eq(schema.sessions.startedAt, row.startedAt),
        row.endedAt === null ? undefined : sql`rowid < (select rowid from ${schema.sessions} where ${schema.sessions.id} = ${id})`,
      );
      const previous = db
        .select({ id: schema.sessions.id })
        .from(schema.sessions)
        .where(
          and(
            eq(schema.sessions.workoutTemplateId, row.workoutTemplateId),
            isNotNull(schema.sessions.endedAt),
            or(lt(schema.sessions.startedAt, row.startedAt), sameInstant),
          ),
        )
        .orderBy(desc(schema.sessions.startedAt), desc(sql`rowid`))
        .limit(1)
        .get();
      return previous ? getSession(previous.id) : null;
    },
    updateSetLog(id, entry) {
      const { exercise, log } = findSetLog(id);
      assertCounts(entry, log.measure);
      const { setType, measure, amount, loadKg, rir, side = null, note } = entry;
      const input: SetLogInput = { setType, ...measured(measure, { amount }), loadKg, rir, side };
      const problems = setLogProblems(input, exercise.loadType, isUnilateral(exercise));
      if (problems.length > 0) throw new RangeError(`invalid Set Log: ${problems.join(", ")}`);
      const changes = note === undefined ? input : { ...input, note: noteOf(note) };
      return toSetLog(db.update(schema.setLogs).set(changes).where(eq(schema.setLogs.id, id)).returning().get());
    },
    placeSetLogs(places) {
      db.transaction((tx) => {
        for (const { id, place } of places) {
          tx.update(schema.setLogs).set({ position: place }).where(eq(schema.setLogs.id, id)).run();
        }
      });
    },
    deleteSetLog(id) {
      const { log } = findSetLog(id);
      db.delete(schema.setLogs).where(eq(schema.setLogs.id, id)).run();
      return log;
    },
    restoreSetLog(deleted) {
      findSessionExercise(deleted.sessionExerciseId);
      db.transaction((tx) => {
        const fromItsPlace = tx
          .select({ id: schema.setLogs.id, position: schema.setLogs.position })
          .from(schema.setLogs)
          .where(eq(schema.setLogs.sessionExerciseId, deleted.sessionExerciseId))
          .all()
          .filter((l) => l.position >= deleted.position);
        // Another may hold its place by now: that one and any after it move along.
        if (fromItsPlace.some((l) => l.position === deleted.position)) {
          for (const { id, position } of fromItsPlace) {
            tx.update(schema.setLogs)
              .set({ position: position + 1 })
              .where(eq(schema.setLogs.id, id))
              .run();
          }
        }
        tx.insert(schema.setLogs).values(deleted).run();
      });
    },
    deleteSession(id) {
      if (!sessionRow(id)) throw new RangeError(`no Session ${id}`);
      removeSession(id);
    },
  };
}
