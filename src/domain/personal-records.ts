import { effectiveLoadKg } from "./effective-load";
import { estimatedOneRepMaxKg, setEstimatedOneRepMaxKg } from "./estimated-one-rep-max";
import type { LoadType } from "./exercise-enrichment";
import { isHardSet } from "./progression";
import { volumeKg, type ReportSetLog } from "./session-report";
import { kg, km, type Kg, type Km } from "./units";

/** What one Session did with one Exercise under one Load Type. A Session with the Exercise twice may give two. */
export interface ExercisePerformance {
  sessionId: string;
  /** Epoch milliseconds. */
  startedAt: number;
  /** The body weight at the time of the Session; null when unknown. */
  bodyWeightKg: Kg | null;
  /** The Load Type the sets were logged under, which says what their loads and amounts mean. */
  loadType: LoadType;
  setLogs: readonly ReportSetLog[];
  /**
   * The distances of the Session's Cardio Logs of the Exercise, in km. A Cardio Log has no Load Type of its own, so these come
   * in a performance of the distance Load Type, and no other Load Type's records read them.
   */
  cardioDistancesKm?: readonly Km[];
}

/**
 * The Personal Records of an Exercise under one Load Type; null where the Load Type has no such measure or nothing was done.
 * Loads are as logged: external weight, added load, or assistance (where less is more). A bodyweight or assisted Exercise's
 * Estimated 1RM and volume need the body weight, so Sessions without a known one give neither.
 */
export interface PersonalRecords {
  /** The heaviest load; the least assistance for an assisted Exercise. */
  loadKg: Kg | null;
  /** The most reps done at each load, the heaviest (or least assisted) first. */
  repsAtLoad: { loadKg: Kg; reps: number }[];
  estimatedOneRepMaxKg: Kg | null;
  /** The most volume one Session did. */
  sessionVolumeKg: Kg | null;
  /** The longest hold of a time-held Exercise. */
  holdSeconds: number | null;
  /** The longest distance of a distance Exercise, in one set or one Cardio Log. */
  distanceKm: Km | null;
}

/** A Personal Record a Session set: what it did, and what it beat. */
export type NewPersonalRecord =
  | { kind: "load"; loadKg: Kg; previousKg: Kg }
  | { kind: "reps"; loadKg: Kg; reps: number; previousReps: number }
  | { kind: "estimated-1rm"; kg: Kg; previousKg: Kg }
  | { kind: "volume"; kg: Kg; previousKg: Kg }
  | { kind: "hold"; seconds: number; previousSeconds: number }
  | { kind: "distance"; km: Km; previousKm: Km };

/**
 * Loads no further apart than this are the same load: a weight typed in lb and the same weight typed or filled in kg differ by
 * a few grams and read the same. Far below any increment that can be loaded.
 */
const SAME_LOAD_KG = 0.05;
/** Ten metres, the finest distance shown in km: a distance record is longer by at least this much. */
const DISTANCE_STEP_KM = 0.01;

/** Binary floating point puts 10.05 − 10 above 0.05 and 0.47 − 0.46 below 0.01; nine decimals is far below anything logged. */
const exact = (value: number) => Math.round(value * 1e9) / 1e9;

const sameLoad = (a: Kg, b: Kg) => exact(Math.abs(a - b)) <= SAME_LOAD_KG;

/** Load moved: `weight` reps of it in a volume, or Epley's factor of it in an Estimated 1RM. */
interface Moved {
  loadKg: Kg;
  weight: number;
}

/**
 * Whether `now` moved more than `before` by more than the sameness of loads can explain. This one rule decides both derived
 * records, so they tie where the loads tie. A load of `now` that is the same load as one of `before` counts as exactly that
 * load, so more reps of it are always more. What then moved from one load to another is uncertain by 50 g for each rep (or each
 * unit of Epley's factor) moved, and a gain must be larger than that.
 */
function beats(now: readonly Moved[], before: readonly Moved[]): boolean {
  const known = before.map((m) => m.loadKg).sort((a, b) => a - b);
  const asBefore = (loadKg: Kg) =>
    known.filter((k) => sameLoad(k, loadKg)).sort((a, b) => Math.abs(a - loadKg) - Math.abs(b - loadKg))[0] ?? loadKg;
  const net = new Map<Kg, number>();
  for (const { loadKg, weight } of now) net.set(asBefore(loadKg), (net.get(asBefore(loadKg)) ?? 0) + weight);
  for (const { loadKg, weight } of before) net.set(loadKg, (net.get(loadKg) ?? 0) - weight);
  let gain = 0;
  let added = 0;
  let removed = 0;
  for (const [loadKg, weight] of net) {
    gain += loadKg * weight;
    if (weight > 0) added += weight;
    else removed -= weight;
  }
  return exact(gain - SAME_LOAD_KG * Math.max(added, removed)) > 0;
}

/** What a Session gives to tell which Exercises have Personal Records; a finished data-layer Session fits. */
export interface RecordedSession {
  exercises: readonly {
    exerciseId: string;
    exerciseName: string | null;
    loadType: LoadType;
    setLogs: readonly Pick<ReportSetLog, "setType">[];
  }[];
  cardioLogs: readonly { exerciseId: string; exerciseName: string | null; distanceKm: Km | null }[];
}

export interface RecordedKind {
  exerciseId: string;
  /** The Exercise's current name; null if it no longer exists. */
  exerciseName: string | null;
  loadType: LoadType;
}

/**
 * Each Exercise, under each Load Type, that has Personal Records over these Sessions: one with a Hard Set logged under it, or,
 * for an Exercise that is a distance one now (`loadTypeNow`), a Cardio Log distance, since a Cardio Log keeps no Load Type.
 */
export function recordedKinds(sessions: readonly RecordedSession[], loadTypeNow: (exerciseId: string) => LoadType | null): RecordedKind[] {
  const kinds = new Map<string, RecordedKind>();
  const add = ({ exerciseId, exerciseName }: Omit<RecordedKind, "loadType">, loadType: LoadType) =>
    kinds.set(JSON.stringify([exerciseId, loadType]), { exerciseId, exerciseName, loadType });
  for (const { exercises, cardioLogs } of sessions) {
    for (const performed of exercises) if (performed.setLogs.some(isHardSet)) add(performed, performed.loadType);
    for (const log of cardioLogs) if (log.distanceKm !== null && loadTypeNow(log.exerciseId) === "distance") add(log, "distance");
  }
  return [...kinds.values()];
}

/** The Session's rows of one Exercise together, in the order Sessions first appear. Rows of another Load Type are left out. */
function sessionsOf(history: readonly ExercisePerformance[], loadType: LoadType) {
  const sessions = new Map<string, ExercisePerformance>();
  for (const performance of history) {
    if (performance.loadType !== loadType) continue;
    const earlier = sessions.get(performance.sessionId);
    sessions.set(performance.sessionId, {
      ...performance,
      setLogs: [...(earlier?.setLogs ?? []), ...performance.setLogs.filter(isHardSet)],
      cardioDistancesKm: [...(earlier?.cardioDistancesKm ?? []), ...(performance.cardioDistancesKm ?? [])],
    });
  }
  return [...sessions.values()];
}

const highest = (values: readonly number[]) => (values.length === 0 ? null : Math.max(...values));
const heaviest = (values: readonly Kg[]) => (values.length === 0 ? null : kg(Math.max(...values)));
const longest = (values: readonly Km[]) => (values.length === 0 ? null : km(Math.max(...values)));

const countsReps = (loadType: LoadType) => loadType === "external" || loadType === "bodyweight" || loadType === "assisted";

/**
 * A Session's volume in kg, 0 included (external weight at 0 kg, or assistance of the whole body weight); null without a Hard
 * Set, or without the body weight it needs.
 */
function volumeOf({ setLogs, loadType, bodyWeightKg }: ExercisePerformance) {
  if (setLogs.length === 0 || (loadType !== "external" && bodyWeightKg === null)) return null;
  const volume = volumeKg(setLogs, loadType, bodyWeightKg);
  // An Exercise that moves nothing of the body has no volume until a load is added to it.
  return volume === 0 && loadType === "bodyweight" ? null : volume;
}

/** What a Session's volume moved; empty when it has none to compare. */
function volumeMoved(session: ExercisePerformance): Moved[] {
  if (volumeOf(session) === null) return [];
  const { setLogs, loadType, bodyWeightKg } = session;
  return setLogs.map((l) => ({ loadKg: effectiveLoadKg(loadType, l.loadKg, bodyWeightKg) ?? kg(0), weight: l.amount }));
}

/** What each of a Session's sets with an Estimated 1RM moved: its load, by Epley's factor for its reps. */
const estimatesMoved = ({ setLogs, loadType, bodyWeightKg }: ExercisePerformance): Moved[] =>
  setLogs
    .filter((l) => setEstimatedOneRepMaxKg(l, loadType, bodyWeightKg) !== null)
    .map((l) => ({ loadKg: effectiveLoadKg(loadType, l.loadKg, bodyWeightKg)!, weight: estimatedOneRepMaxKg(kg(1), l.amount)! }));

const estimateOf = ({ setLogs, loadType, bodyWeightKg }: ExercisePerformance) =>
  heaviest(setLogs.map((l) => setEstimatedOneRepMaxKg(l, loadType, bodyWeightKg)).filter((e) => e !== null));

/** The heaviest logged load of these sets, or the least assistance; null without sets. */
function bestLoad(setLogs: readonly ReportSetLog[], loadType: LoadType) {
  const loads = setLogs.map((l) => l.loadKg ?? 0);
  if (loads.length === 0) return null;
  return kg(loadType === "assisted" ? Math.min(...loads) : Math.max(...loads));
}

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
    distanceKm:
      loadType === "distance"
        ? longest([...sets.flatMap((s) => (s.measure === "km" ? [s.amount] : [])), ...sessions.flatMap((s) => s.cardioDistancesKm!)])
        : null,
  };
  if (!countsReps(loadType)) return records;

  const direction = loadType === "assisted" ? 1 : -1;
  for (const set of sets) {
    const loadKg = set.loadKg ?? kg(0);
    const at = records.repsAtLoad.find((r) => sameLoad(r.loadKg, loadKg));
    if (at) at.reps = Math.max(at.reps, set.amount);
    else records.repsAtLoad.push({ loadKg, reps: set.amount });
  }
  records.repsAtLoad.sort((a, b) => direction * (a.loadKg - b.loadKg));
  records.loadKg = records.repsAtLoad[0]?.loadKg ?? null;
  records.estimatedOneRepMaxKg = heaviest(sessions.map(estimateOf).filter((e) => e !== null));
  records.sessionVolumeKg = heaviest(sessions.map(volumeOf).filter((v) => v !== null));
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
  const current = sessions[at];
  if (at < 0 || current === undefined) return [];
  const earlier = sessions.slice(0, at);
  const before = personalRecords(earlier, loadType);
  const now = personalRecords([current], loadType);
  const set: NewPersonalRecord[] = [];

  const earlierSets = earlier.flatMap((s) => s.setLogs);

  if (countsReps(loadType)) {
    const load = bestLoad(current.setLogs, loadType);
    const previousLoad = bestLoad(earlierSets, loadType);
    if (load !== null && previousLoad !== null) {
      const gain = loadType === "assisted" ? previousLoad - load : load - previousLoad;
      if (exact(gain) > SAME_LOAD_KG) set.push({ kind: "load", loadKg: load, previousKg: previousLoad });
    }
  }
  for (const { loadKg, reps } of now.repsAtLoad) {
    // Every earlier set of the same load counts, whichever of them was logged first.
    const previousReps = highest(earlierSets.filter((s) => sameLoad(s.loadKg ?? kg(0), loadKg)).map((s) => s.amount));
    if (previousReps !== null && reps > previousReps) set.push({ kind: "reps", loadKg, reps, previousReps });
  }
  const estimate = now.estimatedOneRepMaxKg;
  const previousEstimate = before.estimatedOneRepMaxKg;
  const earlierEstimates = earlier.flatMap(estimatesMoved);
  if (
    estimate !== null &&
    previousEstimate !== null &&
    estimatesMoved(current).some((n) => earlierEstimates.every((b) => beats([n], [b])))
  ) {
    set.push({ kind: "estimated-1rm", kg: estimate, previousKg: previousEstimate });
  }
  const volume = now.sessionVolumeKg;
  const previousVolume = before.sessionVolumeKg;
  const moved = volumeMoved(current);
  if (volume !== null && previousVolume !== null && earlier.map(volumeMoved).every((b) => b.length === 0 || beats(moved, b))) {
    set.push({ kind: "volume", kg: volume, previousKg: previousVolume });
  }
  if (now.holdSeconds !== null && before.holdSeconds !== null && now.holdSeconds > before.holdSeconds) {
    set.push({ kind: "hold", seconds: now.holdSeconds, previousSeconds: before.holdSeconds });
  }
  if (now.distanceKm !== null && before.distanceKm !== null && exact(now.distanceKm - before.distanceKm) >= DISTANCE_STEP_KM) {
    set.push({ kind: "distance", km: now.distanceKm, previousKm: before.distanceKm });
  }
  return set;
}

/** One point of the Estimated 1RM over time. */
export interface EstimatedOneRepMaxPoint {
  sessionId: string;
  /** Epoch milliseconds. */
  startedAt: number;
  kg: Kg;
}

/**
 * The Estimated 1RM over time for one Exercise under `loadType`: one point for each Session with an estimate, the highest of its
 * Hard Sets, in the order of `history`. Sets logged under another Load Type are never mixed into the series.
 */
export function estimatedOneRepMaxSeries(history: readonly ExercisePerformance[], loadType: LoadType): EstimatedOneRepMaxPoint[] {
  return sessionsOf(history, loadType).flatMap((session) => {
    const estimate = estimateOf(session);
    return estimate === null ? [] : [{ sessionId: session.sessionId, startedAt: session.startedAt, kg: estimate }];
  });
}

/**
 * Why the Hard Sets under `loadType` give no Estimated 1RM: the body weight it needs is unknown, every set is above the rep
 * cutoff, or no set within it moved a load above 0. Null when there is an estimate, or nothing that could have one.
 */
export function noEstimateReason(history: readonly ExercisePerformance[], loadType: LoadType): "body-weight" | "reps" | "load" | null {
  const sessions = sessionsOf(history, loadType).filter((s) => s.setLogs.length > 0);
  if (!countsReps(loadType) || sessions.length === 0 || sessions.some((s) => estimateOf(s) !== null)) return null;
  if (loadType !== "external" && sessions.some((s) => s.bodyWeightKg === null)) return "body-weight";
  const withinCutoff = sessions.some((s) => s.setLogs.some((l) => estimatedOneRepMaxKg(kg(1), l.amount) !== null));
  return withinCutoff ? "load" : "reps";
}
