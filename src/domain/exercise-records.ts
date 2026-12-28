import type { LoadType } from "./exercise-enrichment";
import type { RecordedKind } from "./personal-records";
import { isHardSet } from "./progression";
import type { ReportSetLog } from "./session-report";
import type { Kg, Km } from "./units";

/** What a finished Session gives to the records; a finished data-layer Session fits. */
export interface RecordedSession {
  id: string;
  /** Epoch milliseconds. */
  startedAt: number;
  exercises: readonly { exerciseId: string; exerciseName: string | null; loadType: LoadType; setLogs: readonly ReportSetLog[] }[];
  cardioLogs: readonly { exerciseId: string; exerciseName: string | null; distanceKm: Km | null }[];
}

/** The set that holds a Personal Record. */
export interface HeldRecord {
  loadKg: Kg | null;
  /** Reps, seconds or km, as the Load Type counts. */
  amount: number;
  startedAt: number;
  /** Whether it surpassed an earlier Session, rather than being the first to count. */
  surpassed: boolean;
}

/** An Exercise under one Load Type, with the sets that hold its two plainest Personal Records. */
export interface ExerciseRecords extends RecordedKind {
  /** The heaviest load, or the least assistance; null for one that is done without a load. */
  weight: HeldRecord | null;
  /** The most reps, the longest hold or the longest distance, at any load. */
  most: HeldRecord;
  /** When the newer of the two was set. */
  newestAt: number;
}

const loadOf = (set: HeldRecord) => set.loadKg ?? 0;
/** The heaviest load, and more of it at the same one; of assistance, the least. */
const heavier = (a: HeldRecord, b: HeldRecord, assisted: boolean) => {
  const by = assisted ? loadOf(b) - loadOf(a) : loadOf(a) - loadOf(b);
  return by > 0 || (by === 0 && a.amount > b.amount);
};
const more = (a: HeldRecord, b: HeldRecord, assisted: boolean) => a.amount > b.amount || (a.amount === b.amount && heavier(a, b, assisted));

/**
 * The records the Sessions set, the Exercise with the newest Personal Record first. Only Hard Sets count, and sets logged under another Load
 * Type have records of their own. A Cardio Log has no Load Type, so its distance counts for an Exercise that is a distance one now.
 */
export function exerciseRecords(
  sessions: readonly RecordedSession[],
  loadTypeNow: (exerciseId: string) => LoadType | null,
): ExerciseRecords[] {
  const held = new Map<string, Omit<ExerciseRecords, "newestAt">>();
  const add = ({ exerciseId, exerciseName }: Omit<RecordedKind, "loadType">, loadType: LoadType, set: Omit<HeldRecord, "surpassed">) => {
    const key = JSON.stringify([exerciseId, loadType]);
    const before = held.get(key);
    const assisted = loadType === "assisted";
    /** What is surpassed within the Session that set it is still the first. */
    const holder = (was: HeldRecord | null | undefined, wins: typeof more): HeldRecord => {
      const now = { ...set, surpassed: was != null && (was.surpassed || was.startedAt < set.startedAt) };
      return was && !wins(now, was, assisted) ? was : now;
    };
    const loaded = assisted || (set.loadKg ?? 0) > 0;
    held.set(key, {
      exerciseId,
      exerciseName,
      loadType,
      weight: loaded ? holder(before?.weight, heavier) : (before?.weight ?? null),
      most: holder(before?.most, more),
    });
  };
  for (const session of [...sessions].sort((a, b) => a.startedAt - b.startedAt)) {
    const { startedAt } = session;
    for (const performed of session.exercises) {
      for (const { amount, loadKg } of performed.setLogs.filter(isHardSet)) {
        add(performed, performed.loadType, { loadKg, amount, startedAt });
      }
    }
    for (const log of session.cardioLogs) {
      if (log.distanceKm === null || loadTypeNow(log.exerciseId) !== "distance") continue;
      add(log, "distance", { loadKg: null, amount: log.distanceKm, startedAt });
    }
  }
  return [...held.values()]
    .map((one) => ({ ...one, newestAt: Math.max(one.most.startedAt, one.weight?.startedAt ?? 0) }))
    .sort((a, b) => b.newestAt - a.newestAt || (a.exerciseName ?? a.exerciseId).localeCompare(b.exerciseName ?? b.exerciseId));
}
