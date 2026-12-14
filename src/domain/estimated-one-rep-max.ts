import { effectiveLoadKg } from "./effective-load";
import type { LoadType } from "./exercise-enrichment";
import { isHardSet } from "./progression";
import type { ReportSetLog } from "./session-report";
import { measureFor } from "./set-prescription";
import { kg, type Kg } from "./units";

/** Above this many reps a set says too little about a single rep, so it gives no estimate. */
const MOST_REPS_ESTIMATED = 12;

/**
 * The Estimated 1RM in kg by Epley: load × (1 + reps / 30). Epley's formula is for more than one rep: a single rep is the
 * load itself. Null above 12 reps, which are excluded since the formula drifts too far from a real single, and without a
 * rep or a load.
 */
export function estimatedOneRepMaxKg(loadKg: Kg, reps: number): Kg | null {
  if (!(loadKg > 0) || reps < 1 || reps > MOST_REPS_ESTIMATED) return null;
  return reps === 1 ? loadKg : kg(loadKg * (1 + reps / 30));
}

/**
 * The Estimated 1RM of one Set Log: only a Hard Set counting reps has one, so holds and distances have none. The load is the
 * one the set moved: for a bodyweight or assisted Exercise it needs the body weight, and is unknown without it.
 */
export function setEstimatedOneRepMaxKg(log: ReportSetLog, loadType: LoadType, bodyWeightKg: Kg | null): Kg | null {
  if (!isHardSet(log) || log.measure !== "reps" || measureFor(loadType) !== "reps") return null;
  const loadKg = effectiveLoadKg(loadType, log.loadKg, bodyWeightKg);
  return loadKg === null ? null : estimatedOneRepMaxKg(loadKg, log.amount);
}
