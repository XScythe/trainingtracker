import { setEstimatedOneRepMaxKg } from "./estimated-one-rep-max";
import type { LoadType } from "./exercise-enrichment";
import { isHardSet } from "./progression";
import { volumeKg, type ReportSetLog } from "./session-report";

/** What one Session did with one Exercise under one Load Type. A Session with the Exercise twice may give two. */
export interface ExercisePerformance {
  sessionId: string;
  /** Epoch milliseconds. */
  startedAt: number;
  /** The body weight at the time of the Session; null when unknown. */
  bodyWeightKg: number | null;
  /** The Load Type the sets were logged under, which says what their loads and amounts mean. */
  loadType: LoadType;
  setLogs: readonly ReportSetLog[];
}

/**
 * The Personal Records of an Exercise under one Load Type; null where the Load Type has no such measure or nothing was done.
 * Loads are as logged: external weight, added load, or assistance (where less is more). A bodyweight or assisted Exercise's
 * Estimated 1RM and volume need the body weight, so Sessions without a known one give neither.
 */
export interface PersonalRecords {
  /** The heaviest load; the least assistance for an assisted Exercise. */
  loadKg: number | null;
  /** The most reps done at each load, the heaviest (or least assisted) first. */
  repsAtLoad: { loadKg: number; reps: number }[];
  estimatedOneRepMaxKg: number | null;
  /** The most volume one Session did. */
  sessionVolumeKg: number | null;
  /** The longest hold of a time-held Exercise. */
  holdSeconds: number | null;
  /** The longest distance of a distance Exercise, in one set. */
  distanceKm: number | null;
}

/** A Personal Record a Session set: what it did, and what it beat. */
export type NewPersonalRecord =
  | { kind: "load"; loadKg: number; previousKg: number }
  | { kind: "reps"; loadKg: number; reps: number; previousReps: number }
  | { kind: "estimated-1rm"; kg: number; previousKg: number }
  | { kind: "volume"; kg: number; previousKg: number }
  | { kind: "hold"; seconds: number; previousSeconds: number }
  | { kind: "distance"; km: number; previousKm: number };

/**
 * Loads closer than this are the same load: a weight typed in lb and the same weight filled from a kg increment differ by a few
 * grams and read the same. Far below any increment that can be loaded.
 */
const SAME_LOAD_KG = 0.05;
/** Ten metres, the finest distance shown in km: distances closer than this are a tie. */
const SAME_DISTANCE_KM = 0.01;

const sameLoad = (a: number, b: number) => Math.abs(a - b) <= SAME_LOAD_KG;

/** The Session's rows of one Exercise together, in the order Sessions first appear. Rows of another Load Type are left out. */
function sessionsOf(history: readonly ExercisePerformance[], loadType: LoadType) {
  const sessions = new Map<string, ExercisePerformance>();
  for (const performance of history) {
    if (performance.loadType !== loadType) continue;
    const earlier = sessions.get(performance.sessionId)?.setLogs ?? [];
    sessions.set(performance.sessionId, { ...performance, setLogs: [...earlier, ...performance.setLogs.filter(isHardSet)] });
  }
  return [...sessions.values()];
}

const highest = (values: readonly number[]) => (values.length === 0 ? null : Math.max(...values));

const countsReps = (loadType: LoadType) => loadType === "external" || loadType === "bodyweight" || loadType === "assisted";

/** A Session's volume in kg, with the reps it was done in; null without any, or without the body weight it needs. */
function volumeOf({ setLogs, loadType, bodyWeightKg }: ExercisePerformance) {
  if (loadType !== "external" && bodyWeightKg === null) return null;
  const kg = volumeKg(setLogs, loadType, bodyWeightKg);
  return kg > 0 ? { kg, reps: setLogs.reduce((n, l) => n + l.amount, 0) } : null;
}

/** The most volume any one of these Sessions did. */
function mostVolume(sessions: readonly ExercisePerformance[]) {
  let most: { kg: number; reps: number } | null = null;
  for (const session of sessions) {
    const volume = volumeOf(session);
    if (volume && (most === null || volume.kg > most.kg)) most = volume;
  }
  return most;
}

const estimateOf = ({ setLogs, loadType, bodyWeightKg }: ExercisePerformance) =>
  highest(setLogs.map((l) => setEstimatedOneRepMaxKg(l, loadType, bodyWeightKg)).filter((kg) => kg !== null));

/**
 * The Personal Records over these performances of one Exercise, for the Load Type `loadType`: sets logged under another Load
 * Type are never mixed in. Only Hard Sets count, so a warm-up never does. Derived from the Set Logs on every call, so editing
 * or deleting one changes them.
 */
export function personalRecords(history: readonly ExercisePerformance[], loadType: LoadType): PersonalRecords {
  const sessions = sessionsOf(history, loadType);
  const sets = sessions.flatMap((s) => s.setLogs);
  const amounts = highest(sets.map((s) => s.amount));
  const records: PersonalRecords = {
    loadKg: null,
    repsAtLoad: [],
    estimatedOneRepMaxKg: null,
    sessionVolumeKg: null,
    holdSeconds: loadType === "time" ? amounts : null,
    distanceKm: loadType === "distance" ? amounts : null,
  };
  if (!countsReps(loadType)) return records;

  const direction = loadType === "assisted" ? 1 : -1;
  for (const set of sets) {
    const loadKg = set.loadKg ?? 0;
    const at = records.repsAtLoad.find((r) => sameLoad(r.loadKg, loadKg));
    if (at) at.reps = Math.max(at.reps, set.amount);
    else records.repsAtLoad.push({ loadKg, reps: set.amount });
  }
  records.repsAtLoad.sort((a, b) => direction * (a.loadKg - b.loadKg));
  records.loadKg = records.repsAtLoad[0]?.loadKg ?? null;
  records.estimatedOneRepMaxKg = highest(sessions.map(estimateOf).filter((kg) => kg !== null));
  records.sessionVolumeKg = mostVolume(sessions)?.kg ?? null;
  return records;
}

/**
 * The Personal Records `sessionId` set for one Exercise under `loadType`, against every Session before it in `history`, which is
 * oldest first. A tie is not a new record, and a measure with nothing before it to beat sets none: the first Session of an
 * Exercise establishes its records rather than setting new ones.
 */
export function personalRecordsSet(history: readonly ExercisePerformance[], sessionId: string, loadType: LoadType): NewPersonalRecord[] {
  const sessions = sessionsOf(history, loadType);
  const at = sessions.findIndex((s) => s.sessionId === sessionId);
  if (at < 0) return [];
  const earlier = sessions.slice(0, at);
  const before = personalRecords(earlier, loadType);
  const now = personalRecords([sessions[at]], loadType);
  const set: NewPersonalRecord[] = [];

  if (now.loadKg !== null && before.loadKg !== null) {
    const gain = loadType === "assisted" ? before.loadKg - now.loadKg : now.loadKg - before.loadKg;
    if (gain > SAME_LOAD_KG) set.push({ kind: "load", loadKg: now.loadKg, previousKg: before.loadKg });
  }
  for (const { loadKg, reps } of now.repsAtLoad) {
    const previous = before.repsAtLoad.find((r) => sameLoad(r.loadKg, loadKg));
    if (previous && reps > previous.reps) set.push({ kind: "reps", loadKg, reps, previousReps: previous.reps });
  }
  const estimate = now.estimatedOneRepMaxKg;
  const previousEstimate = before.estimatedOneRepMaxKg;
  if (estimate !== null && previousEstimate !== null && estimate - previousEstimate > SAME_LOAD_KG) {
    set.push({ kind: "estimated-1rm", kg: estimate, previousKg: previousEstimate });
  }
  const volume = mostVolume([sessions[at]]);
  const previousVolume = mostVolume(earlier);
  // Every rep may carry a load that differs by the few grams of one load, so a volume tie has that much room per rep.
  if (volume && previousVolume && volume.kg - previousVolume.kg > SAME_LOAD_KG * volume.reps) {
    set.push({ kind: "volume", kg: volume.kg, previousKg: previousVolume.kg });
  }
  if (now.holdSeconds !== null && before.holdSeconds !== null && now.holdSeconds > before.holdSeconds) {
    set.push({ kind: "hold", seconds: now.holdSeconds, previousSeconds: before.holdSeconds });
  }
  if (now.distanceKm !== null && before.distanceKm !== null && now.distanceKm - before.distanceKm > SAME_DISTANCE_KM) {
    set.push({ kind: "distance", km: now.distanceKm, previousKm: before.distanceKm });
  }
  return set;
}

/** One point of the Estimated 1RM over time. */
export interface EstimatedOneRepMaxPoint {
  sessionId: string;
  /** Epoch milliseconds. */
  startedAt: number;
  kg: number;
}

/**
 * The Estimated 1RM over time for one Exercise under `loadType`: one point for each Session with an estimate, the highest of its
 * Hard Sets, in the order of `history`. Sets logged under another Load Type are never mixed into the series.
 */
export function estimatedOneRepMaxSeries(history: readonly ExercisePerformance[], loadType: LoadType): EstimatedOneRepMaxPoint[] {
  return sessionsOf(history, loadType).flatMap((session) => {
    const kg = estimateOf(session);
    return kg === null ? [] : [{ sessionId: session.sessionId, startedAt: session.startedAt, kg }];
  });
}
