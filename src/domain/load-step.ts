import { achievableLoadsOf, type GymProfileSettings } from "./gym-profile";
import type { Measure } from "./set-prescription";
import { displayToKg, kg, shownWeight, type Kg, type WeightUnit } from "./units";
import { loadKind, type WarmUpExercise } from "./warm-up";

/** One press of a load's steppers, in the user's unit, where the Gym Profile does not say what can be loaded. */
const LOAD_STEP: Record<WeightUnit, number> = { kg: 2.5, lb: 5 };

/** One press of the steppers of what a set counts; a distance is in the user's unit. */
export const AMOUNT_STEP: Record<Measure, number> = { reps: 1, seconds: 5, km: 0.1 };

export type StepDirection = "up" | "down";

/** The next multiple of `step` above or below `value`, to six decimals and never below 0; a value between two goes to the nearer one that way. */
export function steppedBy(value: number, step: number, direction: StepDirection): number {
  const at = Number((value / step).toFixed(6));
  const to = direction === "up" ? Math.floor(at) + 1 : Math.ceil(at) - 1;
  return Math.max(0, Number((to * step).toFixed(6)));
}

/**
 * The load one press of a stepper gives: the next one the Gym Profile can make for the Exercise, so that a barbell goes up by its
 * smallest pair of plates and a machine by its stack's step. Past what the profile can make, and for an Exercise it says nothing of,
 * the next multiple of 2.5 kg or 5 lb. It always reads as another number in `unit`, except at 0.
 */
export function steppedLoad(
  { profile, exercise }: { profile: GymProfileSettings | null; exercise: WarmUpExercise | null },
  loadKg: Kg,
  direction: StepDirection,
  unit: WeightUnit,
): Kg {
  const kind = profile && exercise?.loadType === "external" ? loadKind(exercise) : null;
  const loads = profile && kind ? achievableLoadsOf(profile, kind) : [];
  const shown = shownWeight(loadKg, unit);
  const next =
    direction === "up"
      ? loads.find((load) => load > loadKg && shownWeight(load, unit) > shown)
      : loads.findLast((load) => load < loadKg && shownWeight(load, unit) < shown);
  return next ?? kg(displayToKg(steppedBy(shown, LOAD_STEP[unit], direction), unit));
}
