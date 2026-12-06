import type { LoadType } from "./exercise-enrichment";
import { nextLoadAbove, type AchievableLoads, type GymProfileSettings } from "./gym-profile";
import type { SetLogInput } from "./set-log";
import type { SetPrescription } from "./set-prescription";

/** The part of a Set Log Double Progression reads. Loads are in kg, amounts in reps, seconds or km. */
export type PerformedSet = Pick<SetLogInput, "setType" | "amount" | "loadKg" | "rir">;

/** The load and amount (reps or seconds) proposed for each set of an Exercise in the next Session; loads in kg. */
export interface ProgressionSuggestion {
  amount: number;
  /** External, added or assisting load in kg; null when none was used. */
  loadKg: number | null;
}

export interface ProgressionInput {
  loadType: LoadType;
  /** The Exercise's Equipment tag, which decides what loads its increments come from. */
  equipment: string | null;
  /** The Exercise Slot's Set Prescription; null for an Exercise added freestyle, which has no top of the range. */
  prescription: SetPrescription | null;
  /** The Set Logs of the most recent Session the Exercise was performed in, in any Set Type. */
  previous: readonly PerformedSet[];
  profile: GymProfileSettings;
}

/** Seconds a time-held Exercise adds when it progresses. */
const SECONDS_STEP = 5;

/** More RIR than the target by this much on a set at the top of the range means the load, not another rep, is next. */
const EASY_RIR_MARGIN = 2;

/** Hard Sets are every Set Type but warm-up. */
export const isHardSet = (s: Pick<SetLogInput, "setType">) => s.setType !== "warm-up";

/** The Gym Profile's load steps that fit an Exercise's Equipment tag; null when none do (bands, other, bodyweight). */
function loadKindFor(equipment: string | null): keyof AchievableLoads | null {
  if (equipment === "barbell" || equipment === "e-z curl bar") return "barbell";
  if (equipment === "dumbbell" || equipment === "kettlebells") return "dumbbell";
  if (equipment === "machine" || equipment === "cable") return "machine";
  return null;
}

/**
 * Double Progression: the Progression Suggestion for an Exercise, from its last Session's Hard Sets.
 *
 * If every Hard Set reached the top of the Set Prescription's range, the load goes up to the smallest the
 * Gym Profile allows and the reps restart at the bottom; otherwise the load stays and the reps aim one
 * above the fewest managed. With RIR recorded, a Hard Set at the top with RIR at or above the target plus 2
 * skips that rep step and takes the load increase, and missing the bottom of the range with RIR 0 aims for
 * the bottom of the range rather than one rep above a miss. When the profile has no heavier load, the load
 * stays and reps continue past the top. Time-held Exercises progress by seconds; bodyweight Exercises by
 * reps, then added load; assisted Exercises by reps. Distance Exercises get none. Null when there is no history.
 */
export function suggestProgression({
  loadType,
  equipment,
  prescription,
  previous,
  profile,
}: ProgressionInput): ProgressionSuggestion | null {
  const hard = previous.filter(isHardSet);
  if (hard.length === 0 || loadType === "distance") return null;

  // The heaviest Hard Set load is the one being progressed; a drop set at a lighter load does not hold it back.
  const loads = hard.map((s) => s.loadKg).filter((l): l is number => l !== null);
  const loadKg = loads.length === 0 ? null : Math.max(...loads);
  const atLoad = hard.filter((s) => s.loadKg === loadKg);
  const fewest = Math.min(...atLoad.map((s) => s.amount));

  if (loadType === "time") return { amount: fewest + SECONDS_STEP, loadKg };

  const oneMoreRep: ProgressionSuggestion = { amount: fewest + 1, loadKg };
  if (loadType === "assisted" || prescription === null) return oneMoreRep;

  const { min, max, rir: targetRir } = prescription;
  const allAtTop = hard.every((s) => s.amount >= max);
  const easyAtTop = targetRir !== null && hard.some((s) => s.amount >= max && s.rir !== null && s.rir >= targetRir + EASY_RIR_MARGIN);
  if (allAtTop || easyAtTop) {
    const kind = loadType === "bodyweight" ? "dumbbell" : loadKindFor(equipment);
    const heavier = kind === null ? null : nextLoadAbove(profile, loadKg ?? 0, kind);
    return heavier === null ? oneMoreRep : { amount: min, loadKg: heavier };
  }
  if (fewest < min && hard.some((s) => s.amount < min && s.rir === 0)) return { amount: min, loadKg };
  return oneMoreRep;
}
