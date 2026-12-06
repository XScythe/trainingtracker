import type { LoadType } from "./exercise-enrichment";
import type { SetLogInput, SetType } from "./set-log";

/** The Set Log facts a Session Report reads; a data-layer Set Log fits. */
export type ReportSetLog = Pick<SetLogInput, "setType" | "measure" | "amount" | "loadKg">;

export interface ReportExercise {
  exerciseId: string;
  /** The Exercise's current name; null if it no longer exists. */
  exerciseName: string | null;
  loadType: LoadType;
  setLogs: readonly ReportSetLog[];
}

/** The Session facts a Session Report reads; a data-layer Session fits. */
export interface ReportSession {
  workoutTemplateId: string | null;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Epoch milliseconds; null while unfinished. */
  endedAt: number | null;
  exercises: readonly ReportExercise[];
}

/** Whether a Set Type makes its Set Log a Hard Set, the unit of training volume: every Set Type but a warm-up. */
export function isHardSet(setType: SetType): boolean {
  return setType !== "warm-up";
}

const hardSetsOf = (logs: readonly ReportSetLog[]) => logs.filter((l) => isHardSet(l.setType));

export function hardSetCount(logs: readonly ReportSetLog[]): number {
  return hardSetsOf(logs).length;
}

/**
 * The load × reps of one set, in kg. An external-weight set moves its load; a bodyweight set the body
 * weight plus any added load, and an assisted set the body weight less the assistance (never below 0).
 * Without a known body weight only a bodyweight set's added load counts, and an assisted set counts
 * nothing. Holds and distances are not load × reps and count nothing.
 */
export function setVolumeKg(log: ReportSetLog, loadType: LoadType, bodyWeightKg: number | null): number {
  if (log.measure !== "reps") return 0;
  const load = log.loadKg ?? 0;
  switch (loadType) {
    case "external":
      return load * log.amount;
    case "bodyweight":
      return (bodyWeightKg === null ? load : bodyWeightKg + load) * log.amount;
    case "assisted":
      return bodyWeightKg === null ? 0 : Math.max(0, bodyWeightKg - load) * log.amount;
    case "time":
    case "distance":
      return 0;
  }
}

/** The volume of an Exercise's Hard Sets in kg; unilateral sides are separate Set Logs, so both are summed. */
export function volumeKg(logs: readonly ReportSetLog[], loadType: LoadType, bodyWeightKg: number | null): number {
  return hardSetsOf(logs).reduce((total, log) => total + setVolumeKg(log, loadType, bodyWeightKg), 0);
}

export type Verdict = "better" | "worse" | "same";

/** An Exercise now against the previous Session of the same Workout Template, over their Hard Sets. */
export interface ExerciseComparison {
  /** The heaviest Hard Set's load in kg; assistance for an assisted Exercise. */
  loadKg: number;
  previousLoadKg: number;
  load: Verdict;
  /** Reps, seconds or km totalled over the Hard Sets. */
  amount: number;
  previousAmount: number;
  reps: Verdict;
}

export interface ExerciseReport {
  exerciseId: string;
  exerciseName: string | null;
  loadType: LoadType;
  hardSets: number;
  volumeKg: number;
  /** Null when there is no previous Session, or it had no Hard Set of this Exercise. */
  comparison: ExerciseComparison | null;
}

/**
 * The Session Report: duration, Hard Sets and volume, with a comparison against the previous Session.
 * Personal Records and Insights join it in later analytics tickets, as further fields beside these.
 */
export interface SessionReport {
  /** Milliseconds from start to end; null while unfinished. */
  durationMs: number | null;
  hardSets: number;
  volumeKg: number;
  /** False for the first Session of its Workout Template, and for a freestyle Session. */
  comparesWithPrevious: boolean;
  exercises: ExerciseReport[];
}

interface Performance {
  loadKg: number;
  amount: number;
}

/** What each Exercise did in a Session: its heaviest Hard Set load and total Hard Set amount; absent without a Hard Set. */
function performances(session: ReportSession): Map<string, Performance> {
  const byExercise = new Map<string, Performance>();
  for (const exercise of session.exercises) {
    for (const log of hardSetsOf(exercise.setLogs)) {
      const seen = byExercise.get(exercise.exerciseId);
      const load = log.loadKg ?? 0;
      byExercise.set(exercise.exerciseId, {
        loadKg: seen ? (exercise.loadType === "assisted" ? Math.min(seen.loadKg, load) : Math.max(seen.loadKg, load)) : load,
        amount: (seen?.amount ?? 0) + log.amount,
      });
    }
  }
  return byExercise;
}

const verdict = (now: number, before: number, lowerIsBetter = false): Verdict => {
  if (now === before) return "same";
  return now > before !== lowerIsBetter ? "better" : "worse";
};

/**
 * `previous` is the Session before it from the same Workout Template, or null for the first.
 * `bodyWeightKg` is the body weight around the Session when known, for bodyweight and assisted volume.
 */
export function sessionReport(session: ReportSession, previous: ReportSession | null, bodyWeightKg: number | null): SessionReport {
  const before = previous ? performances(previous) : null;
  const now = performances(session);
  const exercises = session.exercises.map((e): ExerciseReport => {
    const current = now.get(e.exerciseId);
    const past = before?.get(e.exerciseId);
    return {
      exerciseId: e.exerciseId,
      exerciseName: e.exerciseName,
      loadType: e.loadType,
      hardSets: hardSetCount(e.setLogs),
      volumeKg: volumeKg(e.setLogs, e.loadType, bodyWeightKg),
      comparison:
        current && past
          ? {
              loadKg: current.loadKg,
              previousLoadKg: past.loadKg,
              load: verdict(current.loadKg, past.loadKg, e.loadType === "assisted"),
              amount: current.amount,
              previousAmount: past.amount,
              reps: verdict(current.amount, past.amount),
            }
          : null,
    };
  });
  return {
    durationMs: session.endedAt === null ? null : session.endedAt - session.startedAt,
    hardSets: exercises.reduce((n, e) => n + e.hardSets, 0),
    volumeKg: exercises.reduce((n, e) => n + e.volumeKg, 0),
    comparesWithPrevious: previous !== null,
    exercises,
  };
}
