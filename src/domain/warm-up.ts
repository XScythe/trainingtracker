import type { EquipmentCategory, LoadType } from "./exercise-enrichment";
import { EQUIPMENT_CATEGORY_TAGS, requiredEquipmentOf, supportsExercise } from "./exercise-metadata";
import { achievableLoadsOf, type AchievableLoads, type GymProfileSettings } from "./gym-profile";
import type { HelperTarget } from "./helper-target";
import type { SetType } from "./set-log";
import { kg, shownWeight, type Kg, type WeightUnit } from "./units";

export interface WarmUpSet {
  loadKg: Kg;
  reps: number;
}

/** What the generator needs to know about an Exercise: its Load Type and what it effectively needs. */
export interface WarmUpExercise {
  loadType: LoadType;
  equipment: string | null;
  equipmentCategories?: readonly EquipmentCategory[] | readonly string[];
  barTags?: readonly string[];
  requiredEquipment?: readonly string[];
}

/** Warm-up steps after the empty bar: a fraction of the working load for some reps [editorial]. */
const RAMP: readonly { fraction: number; reps: number }[] = [
  { fraction: 0.5, reps: 5 },
  { fraction: 0.7, reps: 3 },
  { fraction: 0.85, reps: 1 },
];
const EMPTY_BAR_REPS = 10;

/** Loads this close are one load: the precision the Gym Profile's achievable loads are kept to. */
const SAME_KG = 1e-6;
/** A load as the achievable loads hold it, so every comparison here reads the same number. */
const normal = (load: number) => kg(Number(load.toFixed(6)));

/** Which of the Gym Profile's loads an Exercise is loaded with, from the Equipment it effectively requires; null when none. */
export function loadKind(exercise: WarmUpExercise): keyof AchievableLoads | null {
  const required = exercise.requiredEquipment ?? requiredEquipmentOf(exercise);
  if (required.some((tag) => EQUIPMENT_CATEGORY_TAGS.barbell!.includes(tag))) return "barbell";
  if (required.includes("dumbbell")) return "dumbbell";
  if (required.includes("machine")) return "machine";
  return null;
}

/** The nearest of `loads` to `target`; the lighter when two are equally near. */
function nearest(loads: readonly Kg[], target: number): Kg {
  return loads.reduce((best, l) => (Math.abs(l - target) < Math.abs(best - target) - SAME_KG ? l : best));
}

/**
 * Warm-up sets ramping to `working`, the first working load of an external-weight Exercise: for a
 * barbell the empty bar × 10, then about 50% × 5, 70% × 3 and 85% × 1, each rounded to a load the Gym
 * Profile can make (dumbbells and machines skip the bar). A step that rounds to the step before it, or
 * to the working load or above, is left out, all compared as the same normalised kg; so is a step that does not
 * read, in the Session's `unit`, below the number the panel works from (`working.shown`). Bodyweight, assisted,
 * time-held and distance Exercises, Exercises the Gym Profile lacks any required Equipment for, and
 * Equipment the Gym Profile can't load, get none.
 */
export function warmUpSets(
  profile: GymProfileSettings,
  exercise: WarmUpExercise,
  working: Pick<Extract<HelperTarget, { kind: "load" }>, "kg" | "shown">,
  unit: WeightUnit,
): WarmUpSet[] {
  if (exercise.loadType !== "external" || !supportsExercise(profile, exercise)) return [];
  const kind = loadKind(exercise);
  if (kind === null) return [];
  // supportsExercise has settled that the Gym Profile has a bar the Exercise accepts, the EZ bar included: its plates make the loads.
  const loads = achievableLoadsOf(kind === "barbell" ? { ...profile, equipment: [...profile.equipment, "barbell"] } : profile, kind);
  if (loads.length === 0) return [];
  const workingKg = normal(working.kg);
  const steps: WarmUpSet[] =
    kind === "barbell"
      ? [{ loadKg: normal(profile.barbellKg), reps: EMPTY_BAR_REPS }]
      : // Stryker disable next-line ArrayDeclaration: an entry without a load is never a step
        [];
  for (const { fraction, reps } of RAMP) steps.push({ loadKg: nearest(loads, workingKg * fraction), reps });
  const ramp: WarmUpSet[] = [];
  for (const step of steps) {
    const previous = ramp.at(-1)?.loadKg ?? 0;
    const belowWorking = step.loadKg < workingKg - SAME_KG && shownWeight(step.loadKg, unit) < working.shown;
    if (step.loadKg > previous + SAME_KG && belowWorking) ramp.push(step);
  }
  return ramp;
}

/** The steps of `ramp` still to do after the sets `done`: those heavier than any warm-up among them. */
export function warmUpsLeft(ramp: readonly WarmUpSet[], done: readonly { setType: SetType; loadKg: Kg | null }[]): WarmUpSet[] {
  const heaviest = Math.max(0, ...done.flatMap(({ setType, loadKg }) => (setType === "warm-up" && loadKg !== null ? [loadKg] : [])));
  return ramp.filter(({ loadKg }) => loadKg > heaviest + SAME_KG);
}
