import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, max } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type { LoadType } from "../domain/exercise-enrichment";
import { presetSettings, type GymProfileSettings } from "../domain/gym-profile";
import { isHardSet, suggestProgression, type ProgressionSuggestion } from "../domain/progression";
import { setLogProblems, type SetLogInput } from "../domain/set-log";
import { measureFor, type Measure, type SetPrescription } from "../domain/set-prescription";
import { randomUuid } from "./ids";
import * as schema from "./schema";

type Database = BaseSQLiteDatabase<"sync", unknown, typeof schema>;

/** One performed set, as saved when it was recorded. */
export interface SetLog extends SetLogInput {
  id: string;
  /** Epoch milliseconds. */
  recordedAt: number;
}

/** One Exercise performed in a Session, with its Set Logs in the order they were recorded. */
export interface SessionExercise {
  id: string;
  exerciseId: string;
  /** The Exercise's current name; null if the Exercise no longer exists. */
  exerciseName: string | null;
  /** The Exercise's Load Type when it was added to the Session. */
  loadType: LoadType;
  /** What its Set Logs count. */
  measure: Measure;
  /** The Superset it is in, shared with its adjacent neighbours in it; null for a single Exercise. */
  supersetId: string | null;
  /** The Exercise Slot's Set Prescription when the Session started; null for an Exercise added freestyle. */
  prescription: SetPrescription | null;
  setLogs: SetLog[];
}

/** One training occasion: what was performed, with a reference to the Workout Template it followed. */
interface Session {
  id: string;
  /** The Workout Template it followed, by id only; null for a freestyle Session. */
  workoutTemplateId: string | null;
  /** The Workout Template's name when the Session started, or "Freestyle". */
  title: string;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Epoch milliseconds; null while the Session is unfinished. */
  endedAt: number | null;
  exercises: SessionExercise[];
}

/** A Hard Set of an earlier Session, with the Load Type it was performed under, which may differ from the Exercise's now. */
export type PreviousSet = SetLog & { loadType: LoadType };

/** What an Exercise last did: the Hard Sets of the most recent finished Session it was performed in. */
export interface PreviousPerformance {
  sessionId: string;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Its Hard Sets (no warm-ups), row by row in the order the rows were added, each row's in the order they were recorded. */
  sets: PreviousSet[];
}

/** A Set Log as entered; its measure follows the Session Exercise's Load Type. */
export type SetLogEntry = Omit<SetLogInput, "measure">;

export interface SessionApi {
  /**
   * Starts a Session from a Workout Template (copying its Exercise Slots) or freestyle without one,
   * optionally making `gymProfileId` the active Gym Profile first. Only one Session can be unfinished.
   */
  startSession(options?: { workoutTemplateId?: string | null; gymProfileId?: number }): Session;
  getSession(id: string): Session | null;
  /** The Session started but not yet finished, to resume; null when there is none. */
  getUnfinishedSession(): Session | null;
  /** Appends an Exercise to an unfinished Session, without a Set Prescription; never an Excluded Exercise. */
  addSessionExercise(sessionId: string, exerciseId: string): SessionExercise;
  /** Saves a Set Log at once, after the Session Exercise's others; only while its Session is unfinished. */
  recordSetLog(sessionExerciseId: string, entry: SetLogEntry): SetLog;
  /**
   * The Session Exercise's Exercise as last performed, before its own Session: the Hard Sets of every row of it in the most
   * recent finished Session with any, as they were recorded under their own Load Type; null the first time. Derived from history
   * on every call.
   */
  getPreviousPerformance(sessionExerciseId: string): PreviousPerformance | null;
  /**
   * The Progression Suggestion for the Session Exercise by Double Progression from its previous performance at its current
   * Load Type (the most recent finished Session with Hard Sets of that Load Type), its Set Prescription and the active Gym
   * Profile; null the first time, or when it has never been performed at this Load Type. Derived on every call, never stored,
   * so editing a past Session changes it.
   */
  getProgressionSuggestion(sessionExerciseId: string): ProgressionSuggestion | null;
  /** Stamps the Session's end time; Next Up then follows its Workout Template. */
  finishSession(id: string): void;
  /** Deletes an unfinished Session with its Set Logs. */
  discardSession(id: string): void;
}

/** What the Session module needs from the rest of the app data API. */
export interface SessionDependencies {
  exercises(): { id: string; name: string; requiredEquipment: string[]; loadType: LoadType; excluded: boolean }[];
  /** The active Gym Profile's settings; null when there is none. */
  activeGymProfile(): GymProfileSettings | null;
  /** A Workout Template's name and its Exercise Slots in order, with their current Set Prescriptions; throws for an unknown template. */
  workoutTemplate(id: string): {
    name: string;
    slots: (SetPrescription & { exerciseId: string; loadType: LoadType | null; prescribedFor: LoadType; supersetId: string | null })[];
  };
  setActiveGymProfile(id: number): void;
}

const prescriptionOf = ({ sets, measure, min, max: top, rir, restSeconds, loadKg }: SetPrescription): SetPrescription => ({
  sets,
  measure,
  min,
  max: top,
  rir,
  restSeconds,
  loadKg,
});

export function createSessionApi(db: Database, deps: SessionDependencies, now: () => number = () => Date.now()): SessionApi {
  const toSetLog = ({ id, setType, measure, amount, loadKg, rir, recordedAt }: typeof schema.setLogs.$inferSelect): SetLog => ({
    id,
    setType,
    measure,
    amount,
    loadKg,
    rir,
    recordedAt,
  });
  const toSession = (row: typeof schema.sessions.$inferSelect): Session => {
    const names = new Map(deps.exercises().map((e) => [e.id, e.name]));
    const exerciseRows = db
      .select()
      .from(schema.sessionExercises)
      .where(eq(schema.sessionExercises.sessionId, row.id))
      .orderBy(asc(schema.sessionExercises.position))
      .all();
    const logs =
      exerciseRows.length === 0
        ? []
        : db
            .select()
            .from(schema.setLogs)
            .where(
              inArray(
                schema.setLogs.sessionExerciseId,
                exerciseRows.map((e) => e.id),
              ),
            )
            .orderBy(asc(schema.setLogs.position))
            .all();
    return {
      id: row.id,
      workoutTemplateId: row.workoutTemplateId,
      title: row.title,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      exercises: exerciseRows.map((e) => ({
        id: e.id,
        exerciseId: e.exerciseId,
        exerciseName: names.get(e.exerciseId) ?? null,
        loadType: e.loadType,
        measure: measureFor(e.loadType),
        supersetId: e.supersetId,
        prescription: e.prescription,
        setLogs: logs.filter((l) => l.sessionExerciseId === e.id).map(toSetLog),
      })),
    };
  };
  const sessionRow = (id: string) => db.select().from(schema.sessions).where(eq(schema.sessions.id, id)).get();
  const getSession = (id: string) => {
    const row = sessionRow(id);
    return row ? toSession(row) : null;
  };
  const findUnfinished = (id: string) => {
    const row = sessionRow(id);
    if (!row) throw new RangeError(`no Session ${id}`);
    if (row.endedAt !== null) throw new RangeError(`Session ${id} is finished`);
    return row;
  };
  const sessionExerciseRow = (id: string) => {
    const row = db.select().from(schema.sessionExercises).where(eq(schema.sessionExercises.id, id)).get();
    if (!row) throw new RangeError(`no Session Exercise ${id}`);
    return row;
  };
  /**
   * The Hard Sets of the most recent finished Session before the Session Exercise's own that has any of the Exercise's rows, with
   * every row of the Exercise in it read in the order the rows were added. With `loadType`, only the rows of that Load Type count,
   * since another Load Type's amounts and loads mean something else.
   */
  const previousPerformance = (sessionExerciseId: string, loadType?: LoadType): PreviousPerformance | null => {
    const own = sessionExerciseRow(sessionExerciseId);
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
        db
          .select()
          .from(schema.setLogs)
          .where(eq(schema.setLogs.sessionExerciseId, row.id))
          .orderBy(asc(schema.setLogs.position))
          .all()
          .filter(isHardSet)
          .map((log) => ({ ...toSetLog(log), loadType: row.loadType })),
      );
      if (sets.length > 0) return { sessionId, startedAt: sessionRows[0].startedAt, sets };
    }
    return null;
  };
  const unfinishedRow = () => db.select().from(schema.sessions).where(isNull(schema.sessions.endedAt)).get();

  return {
    startSession({ workoutTemplateId = null, gymProfileId } = {}) {
      if (unfinishedRow()) throw new RangeError("a Session is already unfinished; resume or discard it first");
      const template = workoutTemplateId === null ? null : deps.workoutTemplate(workoutTemplateId);
      if (gymProfileId !== undefined) deps.setActiveGymProfile(gymProfileId);
      const id = randomUuid();
      db.transaction((tx) => {
        tx.insert(schema.sessions)
          .values({ id, workoutTemplateId, title: template?.name ?? "Freestyle", startedAt: now() })
          .run();
        for (const [position, slot] of (template?.slots ?? []).entries()) {
          tx.insert(schema.sessionExercises)
            .values({
              id: randomUuid(),
              sessionId: id,
              position,
              exerciseId: slot.exerciseId,
              loadType: slot.loadType ?? slot.prescribedFor,
              supersetId: slot.supersetId,
              prescription: prescriptionOf(slot),
            })
            .run();
        }
      });
      return getSession(id)!;
    },
    getSession,
    getUnfinishedSession() {
      const row = unfinishedRow();
      return row ? toSession(row) : null;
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
        .values({ id, sessionId, position: (last?.position ?? -1) + 1, exerciseId, loadType: exercise.loadType, prescription: null })
        .run();
      return getSession(sessionId)!.exercises.find((e) => e.id === id)!;
    },
    recordSetLog(sessionExerciseId, { setType, amount, loadKg, rir }) {
      const exercise = db.select().from(schema.sessionExercises).where(eq(schema.sessionExercises.id, sessionExerciseId)).get();
      if (!exercise) throw new RangeError(`no Session Exercise ${sessionExerciseId}`);
      findUnfinished(exercise.sessionId);
      const input: SetLogInput = { setType, measure: measureFor(exercise.loadType), amount, loadKg, rir };
      const problems = setLogProblems(input, exercise.loadType);
      if (problems.length > 0) throw new RangeError(`invalid Set Log: ${problems.join(", ")}`);
      const last = db
        .select({ position: max(schema.setLogs.position) })
        .from(schema.setLogs)
        .where(eq(schema.setLogs.sessionExerciseId, sessionExerciseId))
        .get();
      const row = db
        .insert(schema.setLogs)
        .values({ ...input, id: randomUuid(), sessionExerciseId, position: (last?.position ?? -1) + 1, recordedAt: now() })
        .returning()
        .get();
      return toSetLog(row);
    },
    getPreviousPerformance: (id) => previousPerformance(id),
    getProgressionSuggestion(sessionExerciseId) {
      const own = sessionExerciseRow(sessionExerciseId);
      const previous = previousPerformance(sessionExerciseId, own.loadType);
      if (!previous) return null;
      return suggestProgression({
        loadType: own.loadType,
        requiredEquipment: deps.exercises().find((e) => e.id === own.exerciseId)?.requiredEquipment ?? [],
        prescription: own.prescription,
        previous: previous.sets,
        profile: deps.activeGymProfile() ?? presetSettings("blank"),
      });
    },
    finishSession(id) {
      findUnfinished(id);
      db.update(schema.sessions).set({ endedAt: now() }).where(eq(schema.sessions.id, id)).run();
    },
    discardSession(id) {
      findUnfinished(id);
      db.transaction((tx) => {
        const exerciseIds = tx
          .select({ id: schema.sessionExercises.id })
          .from(schema.sessionExercises)
          .where(eq(schema.sessionExercises.sessionId, id))
          .all()
          .map((e) => e.id);
        if (exerciseIds.length > 0) tx.delete(schema.setLogs).where(inArray(schema.setLogs.sessionExerciseId, exerciseIds)).run();
        tx.delete(schema.sessionExercises).where(eq(schema.sessionExercises.sessionId, id)).run();
        tx.delete(schema.sessions)
          .where(and(eq(schema.sessions.id, id), isNull(schema.sessions.endedAt)))
          .run();
      });
    },
  };
}
