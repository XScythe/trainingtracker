import type { LoadType } from "./exercise-enrichment";
import { movedBodyWeightKg } from "./body-weight-share";
import { setEstimatedOneRepMaxKg } from "./estimated-one-rep-max";
import { personalRecordsSet, type ExercisePerformance, type NewPersonalRecord } from "./personal-records";
import { isHardSet, isSameKind } from "./progression";
import { setVolumeKg, type ReportSetLog, type Verdict } from "./session-report";
import type { SetLogInput } from "./set-log";
import { measured, type Measured } from "./set-prescription";
import { kg, type Kg } from "./units";

/** A set with the Load Type it was done as, which says what its load means. */
type DoneSet = SetLogInput & { loadType: LoadType };

/** A set against last Session's at the same position: more, less or the same, of load and of amount. */
export type SetComparison = {
  /** kg more than last time, as logged: added load for a bodyweight Exercise, assistance for an assisted one. 0 without a load. */
  loadKg: Kg;
  verdict: Verdict;
} & Measured<"amount">;

/** Far below any load or distance logged; floating point leaves equal ones differing in the last bits, or by −0. */
const clean = (value: number) => Number(value.toFixed(6)) + 0;

const verdictOf = (gain: number): Verdict => (gain === 0 ? "same" : gain > 0 ? "better" : "worse");

/**
 * How a set just logged compares with the one at its position last time, `before`; null when there is none, for a warm-up, and for
 * a set measured another way. At the same load the amount decides. At another load the Estimated 1RM does, so that fewer reps of
 * more load can be better; without one (a hold, more reps than Epley's formula takes, an unknown body weight) the load does.
 */
export function compareSet(now: DoneSet, before: DoneSet | null, bodyWeightKg: Kg | null): SetComparison | null {
  if (before === null || !isHardSet(now) || !isSameKind(before, now)) return null;
  const loadKg = kg(clean((now.loadKg ?? 0) - (before.loadKg ?? 0)));
  const amount = clean(now.amount - before.amount);
  const compared = { loadKg, ...measured(now.measure, { amount }) };
  if (loadKg === 0) return { ...compared, verdict: verdictOf(amount) };
  const [estimate, estimateBefore] = [now, before].map((set) => setEstimatedOneRepMaxKg(set, set.loadType, bodyWeightKg));
  if (estimate != null && estimateBefore != null) return { ...compared, verdict: verdictOf(clean(estimate - estimateBefore)) };
  return { ...compared, verdict: verdictOf(now.loadType === "assisted" ? 0 - loadKg : loadKg) };
}

/** Hard Sets of the Session so far, each beside last time's at its position. */
export interface ComparedSets {
  loadType: LoadType;
  bodyWeightShare?: number;
  sets: readonly { now: ReportSetLog; before: (ReportSetLog & { loadType: LoadType }) | null }[];
}

/**
 * How much more volume the sets logged so far moved than the same sets did last time, in kg: a Session underway is compared with
 * what last time's had done by the same point, not with the whole of it. Null while no set has one to compare with that moves a load.
 */
export function volumeAheadKg(exercises: readonly ComparedSets[], bodyWeightKg: Kg | null): Kg | null {
  let ahead = 0;
  let compared = false;
  for (const { loadType, bodyWeightShare, sets } of exercises) {
    const movedKg = movedBodyWeightKg(bodyWeightKg, { bodyWeightShare });
    for (const { now, before } of sets) {
      if (before === null || !isHardSet(now) || now.measure !== "reps" || !isSameKind(before, { loadType, measure: now.measure })) continue;
      // Without the body weight an assisted set moves an unknown load, which counts as nothing on both sides.
      const [volume, volumeBefore] = [now, before].map((set) => setVolumeKg(set, loadType, movedKg));
      if (volume === 0 && volumeBefore === 0) continue;
      ahead += volume! - volumeBefore!;
      compared = true;
    }
  }
  return compared ? kg(clean(ahead)) : null;
}

/**
 * The Personal Records each set of the Session underway set as it was logged, by the Set Log's id, against `history`, the finished
 * Sessions, and the sets logged before it. `performance` holds the Session's sets of the Exercise in the order they were recorded.
 * The volume of a whole Session is left to its report: while one is underway it would be beaten by every set after the first
 * that beats it.
 */
export function recordsBySet(
  history: readonly ExercisePerformance[],
  performance: Omit<ExercisePerformance, "setLogs"> & { setLogs: readonly (ReportSetLog & { id: string })[] },
): Map<string, NewPersonalRecord[]> {
  const { sessionId, loadType, setLogs } = performance;
  const bySet = new Map<string, NewPersonalRecord[]>();
  if (!history.some((p) => p.loadType === loadType)) return bySet;
  let earlier = "";
  for (const [at, log] of setLogs.entries()) {
    if (!isHardSet(log)) continue;
    const upToHere = { ...performance, setLogs: setLogs.slice(0, at + 1) };
    const records = personalRecordsSet([...history, upToHere], sessionId, loadType).filter((record) => record.kind !== "volume");
    const known = new Set(earlier.split("\n"));
    const fresh = records.filter((record) => !known.has(JSON.stringify(record)));
    earlier = records.map((record) => JSON.stringify(record)).join("\n");
    if (fresh.length > 0) bySet.set(log.id, fresh);
  }
  return bySet;
}
