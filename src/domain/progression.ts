import type { LoadType } from "./exercise-enrichment";
import { nextLoadAbove, type AchievableLoads, type GymProfileSettings } from "./gym-profile";
import type { SetLogInput } from "./set-log";
import { measured, type Measure, type Measured, type SetPrescription } from "./set-prescription";
import { kg, type Kg, type WeightUnit } from "./units";

/** The part of a Set Log Double Progression reads. Loads are in kg, amounts in reps, seconds or km. */
export type PerformedSet = Pick<SetLogInput, "setType" | "loadKg" | "rir"> & Measured<"amount">;

/** The load and amount (reps or seconds) proposed for each set of an Exercise in the next Session; loads in kg. */
export interface ProgressionSuggestion {
  amount: number;
  /** External, added or assisting load in kg; null when none was used. */
  loadKg: Kg | null;
}

export interface ProgressionInput {
  loadType: LoadType;
  /** The Exercise's effective requirement (Gym Profile tags it needs), which decides what loads its increments come from. */
  requiredEquipment: readonly string[];
  /** The Exercise Slot's Set Prescription; null for an Exercise added freestyle, which has no top of the range. */
  prescription: SetPrescription | null;
  /** The Set Logs of the most recent Session the Exercise was performed in, in any Set Type. */
  previous: readonly PerformedSet[];
  profile: GymProfileSettings;
  /** The unit the Session shows loads in, which decides whether a heavier load reads as one. */
  unit: WeightUnit;
}

/** Seconds a time-held Exercise adds when it progresses. */
const SECONDS_STEP = 5;

/** More RIR than the target by this much on a set at the top of the range means the load, not another rep, is next. */
export const EASY_RIR_MARGIN = 2;

/** Hard Sets are every Set Type but warm-up. */
export const isHardSet = (s: Pick<SetLogInput, "setType">) => s.setType !== "warm-up";

/**
 * The Gym Profile's load source an Exercise's increments come from, read from its effective requirement and not from the
 * Equipment tag it is listed under: the barbell's bar and plates (an E-Z bar alone does not use them), the dumbbell steps or the
 * machine stack. Null when the requirement names none of them, more than one, or a load source the profile has no steps for
 * (cable stacks, kettlebells), since the load's source is then unknown.
 */
function loadKindFor(requiredEquipment: readonly string[]): keyof AchievableLoads | null {
  if (requiredEquipment.includes("cable") || requiredEquipment.includes("kettlebells")) return null;
  const kinds = (["barbell", "dumbbell", "machine"] as const).filter((kind) => requiredEquipment.includes(kind));
  return (kinds.length === 1 ? kinds[0] : null) ?? null;
}

/**
 * Double Progression: the Progression Suggestion for an Exercise, from its last Session's Hard Sets.
 *
 * If every Hard Set reached the top of the Set Prescription's range, the load goes up to the smallest the
 * Gym Profile allows and the reps restart at the bottom; otherwise the load stays and the reps aim one
 * above the fewest managed. With RIR recorded, a Hard Set at the top with RIR at or above the target plus 2
 * skips that rep step and takes the load increase, and missing the bottom of the range with RIR 0 aims for
 * the bottom of the range rather than one rep above a miss. When the profile has no load that is heavier and
 * reads heavier, the load stays and reps continue past the top. Time-held Exercises progress by seconds; bodyweight Exercises by
 * reps, then added load; assisted Exercises by reps. Distance Exercises get none. Null when there is no history.
 */
export function suggestProgression({
  loadType,
  requiredEquipment,
  prescription,
  previous,
  profile,
  unit,
}: ProgressionInput): ProgressionSuggestion | null {
  const hard = previous.filter(isHardSet);
  if (hard.length === 0 || loadType === "distance") return null;

  // The heaviest Hard Set load is the one being progressed; a drop set at a lighter load does not hold it back.
  const loads = hard.map((s) => s.loadKg).filter((l): l is Kg => l !== null);
  const loadKg = loads.length === 0 ? null : kg(Math.max(...loads));
  const atLoad = hard.filter((s) => s.loadKg === loadKg);
  const fewest = Math.min(...atLoad.map((s) => s.amount));

  if (loadType === "time") return { amount: fewest + SECONDS_STEP, loadKg };

  const oneMoreRep: ProgressionSuggestion = { amount: fewest + 1, loadKg };
  if (loadType === "assisted" || prescription === null) return oneMoreRep;

  const { min, max, rir: targetRir } = prescription;
  const allAtTop = hard.every((s) => s.amount >= max);
  // RIR is read where it would act: at the heaviest load, which is the one a load increase or a reset would change.
  const easyAtTop =
    targetRir !== null &&
    atLoad.some(
      (s) =>
        s.amount >= max &&
        // Stryker disable next-line ConditionalExpression: a null RIR compares as 0, below any target plus the margin
        s.rir !== null &&
        s.rir >= targetRir + EASY_RIR_MARGIN,
    );
  if (allAtTop || easyAtTop) {
    const kind = loadType === "bodyweight" ? "dumbbell" : loadKindFor(requiredEquipment);
    const heavier = kind === null ? null : nextLoadAbove(profile, loadKg ?? kg(0), kind, unit);
    return heavier === null ? oneMoreRep : { amount: min, loadKg: heavier };
  }
  if (atLoad.some((s) => s.amount < min && s.rir === 0)) return { amount: min, loadKg };
  return oneMoreRep;
}

/** A stored set's load and amount, with what the amount counts; what a row of a set table is filled with. */
export type StoredSet = { loadKg: Kg | null } & Measured<"amount">;

/** A stored set, with the Load Type it was done as. */
type DoneAs = StoredSet & { loadType: LoadType };

/** The load and amount of a stored set and nothing else of it, the amount still counting what it did. */
export const storedSetOf = ({ loadKg, measure, amount }: StoredSet): StoredSet => ({ loadKg, ...measured(measure, { amount }) });

/** What says whether two sets compare: the Load Type they were done as and what their amounts count. */
interface Kind {
  loadType: LoadType;
  measure: Measure;
}

/** Whether a set of history means the same as the Exercise's sets do now: only then does it fill one. */
export function isSameKind(previous: Kind, now: Kind): boolean {
  return previous.loadType === now.loadType && previous.measure === now.measure;
}

/**
 * What a set about to be logged starts from: last time's set at its position when it is of the same kind, load and amount as
 * they were, else the Hard Set just logged in this Session, so that a repeated set is one tap. Null with neither. The
 * Progression Suggestion fills nothing: doing more is the user's choice.
 */
export function setPrefill({
  previous,
  justLogged,
  ...now
}: {
  previous: DoneAs | null;
  justLogged: StoredSet | null;
} & Kind): StoredSet | null {
  const source = previous && isSameKind(previous, now) ? previous : justLogged;
  return source && storedSetOf(source);
}

/** A Hard Set done in this Session: the load it would have been filled with, and the one it was done with. */
export interface LoadDone {
  prefilledKg: Kg | null;
  loadKg: Kg | null;
}

/**
 * Adds to `done` a load changed in a set that had no history, from the one it started with: every set that was to have that
 * load takes the new one.
 */
export function changeLoad(done: LoadDone[], from: Kg | null, to: Kg | null): void {
  const planned = [...new Set([...done.map(({ prefilledKg }) => prefilledKg), from])];
  const had = planned.filter((prefilledKg) => carryLoad({ loadKg: prefilledKg, measure: "reps", amount: 0 }, done)!.loadKg === from);
  done.push(...had.map((prefilledKg) => ({ prefilledKg, loadKg: to })));
}

/**
 * What a set still to log starts from after the sets `done` before it: one planned with the load that was changed on the way takes the
 * changed one. A set planned with another load keeps it, so that a ramp or a back-off set stays what it is.
 */
export function carryLoad(prefill: StoredSet | null, done: readonly LoadDone[]): StoredSet | null {
  const changed = prefill && done.findLast(({ prefilledKg }) => prefilledKg === prefill.loadKg);
  return changed ? { ...prefill, loadKg: changed.loadKg } : prefill;
}
