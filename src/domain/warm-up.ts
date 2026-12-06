import type { EquipmentCategory, LoadType } from "./exercise-enrichment";
import { achievableLoads, type GymProfileSettings } from "./gym-profile";

export interface WarmUpSet {
  loadKg: number;
  reps: number;
}

/** What the generator needs to know about an Exercise. */
export interface WarmUpExercise {
  loadType: LoadType;
  equipmentCategories: readonly EquipmentCategory[];
}

/** Warm-up steps after the empty bar: a fraction of the working load for some reps [editorial]. */
const RAMP: readonly { fraction: number; reps: number }[] = [
  { fraction: 0.5, reps: 5 },
  { fraction: 0.7, reps: 3 },
  { fraction: 0.85, reps: 1 },
];
const EMPTY_BAR_REPS = 10;

/** The loads the Gym Profile can make for the Exercise's equipment, ascending; empty when it can't load it. */
function loadableKg(profile: GymProfileSettings, categories: readonly EquipmentCategory[]): number[] {
  if (categories.includes("barbell")) return achievableLoads(profile).barbell;
  if (categories.includes("dumbbell")) return achievableLoads(profile).dumbbell;
  if (categories.includes("machine")) return achievableLoads(profile).machine;
  return [];
}

/** The nearest of `loads` to `target`; the lighter when two are equally near. */
function nearest(loads: readonly number[], target: number): number {
  return loads.reduce((best, l) => (Math.abs(l - target) < Math.abs(best - target) - 1e-9 ? l : best));
}

/**
 * Warm-up sets ramping to `workingKg`, the first working load of an external-weight Exercise: for a
 * barbell the empty bar × 10, then about 50% × 5, 70% × 3 and 85% × 1, each rounded to a load the Gym
 * Profile can make (dumbbells and machines skip the bar). A step that rounds to the step before it, or
 * to the working load or above, is left out. Bodyweight, assisted, time-held and distance Exercises, and
 * equipment the Gym Profile can't load, get none.
 */
export function warmUpSets(profile: GymProfileSettings, exercise: WarmUpExercise, workingKg: number): WarmUpSet[] {
  if (exercise.loadType !== "external") return [];
  const loads = loadableKg(profile, exercise.equipmentCategories);
  if (loads.length === 0) return [];
  const steps: WarmUpSet[] = exercise.equipmentCategories.includes("barbell") ? [{ loadKg: profile.barbellKg, reps: EMPTY_BAR_REPS }] : [];
  for (const { fraction, reps } of RAMP) steps.push({ loadKg: nearest(loads, workingKg * fraction), reps });
  const ramp: WarmUpSet[] = [];
  for (const step of steps) {
    const previous = ramp.at(-1)?.loadKg ?? 0;
    if (step.loadKg > previous && step.loadKg < workingKg) ramp.push(step);
  }
  return ramp;
}
