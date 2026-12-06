import { asc, desc, eq, inArray, isNotNull, isNull, max, sql } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type { LoadType } from "../domain/exercise-enrichment";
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
  exercises: SessionExercise[];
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
  /** Stamps the Session's end time; Next Up then follows its Workout Template. */
  finishSession(id: string): void;
  /** Deletes an unfinished Session with its Set Logs. */
  discardSession(id: string): void;
  /** Finished Sessions, newest first. */
  listSessions(): Session[];
  /** The latest finished Session of the same Workout Template that started before this one; null for the first, and for a freestyle or unknown Session. */
  getPreviousSession(id: string): Session | null;
  /** Replaces a Set Log's values, in a finished Session too; its measure, place and time stay. */
  updateSetLog(id: string, entry: SetLogEntry): SetLog;
  /** Deletes one Set Log, in a finished Session too. */
  deleteSetLog(id: string): void;
  /** Deletes a Session, finished or not, with its Exercises and Set Logs. */
  deleteSession(id: string): void;
}

/** What the Session module needs from the rest of the app data API. */
export interface SessionDependencies {
  exercises(): { id: string; name: string; loadType: LoadType; excluded: boolean }[];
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

export function createSessionApi(db: Database, deps: SessionDependencies, now: () => number = Date.now): SessionApi {
  const toSetLog = ({ id, setType, measure, amount, loadKg, rir, recordedAt }: typeof schema.setLogs.$inferSelect): SetLog => ({
    id,
    setType,
    measure,
    amount,
    loadKg,
    rir,
    recordedAt,
  });
  const exerciseNames = () => new Map(deps.exercises().map((e) => [e.id, e.name]));
  const toSession = (row: typeof schema.sessions.$inferSelect, names = exerciseNames()): Session => {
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
  /** Finished Sessions newest first; Sessions that started in the same millisecond keep the order they were saved in, latest first. */
  const finishedRows = () =>
    db
      .select()
      .from(schema.sessions)
      .where(isNotNull(schema.sessions.endedAt))
      .orderBy(desc(schema.sessions.startedAt), desc(sql`rowid`))
      .all();
  const findSetLog = (id: string) => {
    const log = db.select().from(schema.setLogs).where(eq(schema.setLogs.id, id)).get();
    if (!log) throw new RangeError(`no Set Log ${id}`);
    const exercise = db.select().from(schema.sessionExercises).where(eq(schema.sessionExercises.id, log.sessionExerciseId)).get()!;
    return { log, exercise };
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
      tx.delete(schema.sessions).where(eq(schema.sessions.id, id)).run();
    });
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
    finishSession(id) {
      findUnfinished(id);
      db.update(schema.sessions).set({ endedAt: now() }).where(eq(schema.sessions.id, id)).run();
    },
    discardSession(id) {
      findUnfinished(id);
      removeSession(id);
    },
    listSessions() {
      const names = exerciseNames();
      return finishedRows().map((row) => toSession(row, names));
    },
    getPreviousSession(id) {
      const row = sessionRow(id);
      if (!row || row.workoutTemplateId === null) return null;
      const sameTemplate = finishedRows().filter((r) => r.workoutTemplateId === row.workoutTemplateId);
      const at = sameTemplate.findIndex((r) => r.id === id);
      // A finished Session's next-older entry; an unfinished one is not listed, so the first that started earlier.
      const previous = at >= 0 ? sameTemplate[at + 1] : sameTemplate.find((r) => r.startedAt <= row.startedAt);
      return previous ? toSession(previous) : null;
    },
    updateSetLog(id, { setType, amount, loadKg, rir }) {
      const { exercise, log } = findSetLog(id);
      const input: SetLogInput = { setType, measure: log.measure, amount, loadKg, rir };
      const problems = setLogProblems(input, exercise.loadType);
      if (problems.length > 0) throw new RangeError(`invalid Set Log: ${problems.join(", ")}`);
      return toSetLog(db.update(schema.setLogs).set(input).where(eq(schema.setLogs.id, id)).returning().get());
    },
    deleteSetLog(id) {
      findSetLog(id);
      db.delete(schema.setLogs).where(eq(schema.setLogs.id, id)).run();
    },
    deleteSession(id) {
      if (!sessionRow(id)) throw new RangeError(`no Session ${id}`);
      removeSession(id);
    },
  };
}
