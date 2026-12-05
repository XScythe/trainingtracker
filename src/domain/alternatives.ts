import type { GymProfileSettings } from "./gym-profile";
import { PULL_UP_BAR, supportsExercise } from "./gym-profile";

export interface AlternativeCandidate {
  id: string;
  name: string;
  equipment: string | null;
  equipmentCategories?: readonly string[];
  movementPattern: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
}

export interface Alternatives<T> {
  samePattern: T[];
  sameMuscles: T[];
}

const CATEGORY_TAGS: Record<string, readonly string[]> = {
  barbell: ["barbell", "e-z curl bar"],
  dumbbell: ["dumbbell"],
  kettlebell: ["kettlebells"],
  machine: ["machine"],
  cable: ["cable"],
  band: ["bands"],
  ball: ["medicine ball", "exercise ball"],
  other: ["other", "foam roll"],
  "pull-up bar": [PULL_UP_BAR],
};

/** Equipment categories an Exercise needs; null when its enrichment does not say. Bodyweight needs nothing. */
const requiredCategories = (e: AlternativeCandidate): string[] | null =>
  e.equipmentCategories?.length ? e.equipmentCategories.filter((c) => c !== "bodyweight").sort() : null;

/** Hand-verified from the bundled instructions: the bar tags that satisfy the barbell category when they differ from the listed Equipment tag. */
const EZ = ["e-z curl bar"];
const EITHER_BAR = ["barbell", "e-z curl bar"];
const BAR_TAGS: Record<string, readonly string[]> = {
  "Close-Grip_EZ_Bar_Curl": EZ,
  Decline_EZ_Bar_Triceps_Extension: EZ,
  Preacher_Curl: EZ,
  "Lying_Close-Grip_Barbell_Triceps_Extension_Behind_The_Head": EITHER_BAR,
  Lying_High_Bench_Barbell_Curl: EITHER_BAR,
  "Seated_Close-Grip_Concentration_Barbell_Curl": EITHER_BAR,
  Standing_Overhead_Barbell_Triceps_Extension: EITHER_BAR,
  "Lying_Close-Grip_Barbell_Triceps_Press_To_Chin": EITHER_BAR,
  Lying_Triceps_Press: EITHER_BAR,
  Spider_Curl: ["barbell"],
};

/** Each category needs the exact tag the Exercise lists when that tag belongs to it, else the category's own tag, so independently selectable options stay distinct. */
const hasRequiredEquipment = (profile: Pick<GymProfileSettings, "equipment">, e: AlternativeCandidate) => {
  const required = requiredCategories(e);
  if (!required) return supportsExercise(profile, e);
  return required.every((c) => {
    const tags = CATEGORY_TAGS[c];
    if (!tags) return true;
    const bars = c === "barbell" ? BAR_TAGS[e.id] : undefined;
    if (bars) return bars.some((t) => profile.equipment.includes(t));
    const own = e.equipment && tags.includes(e.equipment) ? e.equipment : tags[0];
    return profile.equipment.includes(own);
  });
};

const equipmentKey = (e: AlternativeCandidate) => {
  const required = requiredCategories(e);
  return required ? required.join("+") || "body only" : (e.equipment ?? "body only");
};

const overlap = (a: readonly string[], b: readonly string[]) => a.filter((m) => b.includes(m)).length;

function score(from: AlternativeCandidate, to: AlternativeCandidate): number {
  const primary = overlap(from.primaryMuscles, to.primaryMuscles) / new Set([...from.primaryMuscles, ...to.primaryMuscles]).size;
  const secondary =
    overlap(from.secondaryMuscles, to.secondaryMuscles) / Math.max(1, new Set([...from.secondaryMuscles, ...to.secondaryMuscles]).size);
  return primary * 2 + secondary;
}

/** Same Pattern: same Movement Pattern and a shared primary muscle, different Equipment. Same Muscles: other Exercises sharing a primary muscle, any pattern. Same Muscles includes Same Pattern results. Supported by the profile, best match first. */
export function alternativesFor<T extends AlternativeCandidate>(
  exercise: AlternativeCandidate,
  library: readonly T[],
  profile: Pick<GymProfileSettings, "equipment">,
): Alternatives<T> {
  const ranked = library
    .filter((e) => e.id !== exercise.id && hasRequiredEquipment(profile, e) && overlap(exercise.primaryMuscles, e.primaryMuscles) > 0)
    .map((e) => ({ e, s: score(exercise, e) }))
    .sort((a, b) => b.s - a.s || a.e.name.localeCompare(b.e.name))
    .map(({ e }) => e);
  const isSamePattern = (e: T) => e.movementPattern === exercise.movementPattern && equipmentKey(e) !== equipmentKey(exercise);
  return { samePattern: ranked.filter(isSamePattern), sameMuscles: ranked };
}
