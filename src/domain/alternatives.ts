import type { GymProfileSettings } from "./gym-profile";
import { PULL_UP_BAR, supportsExercise } from "./gym-profile";

export interface AlternativeCandidate {
  id: string;
  name: string;
  equipment: string | null;
  equipmentCategories?: readonly string[];
  barTags?: readonly string[];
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

/** Each category needs the exact tag the Exercise lists when that tag belongs to it, else the category's own tag, so independently selectable options stay distinct. */
const hasRequiredEquipment = (profile: Pick<GymProfileSettings, "equipment">, e: AlternativeCandidate) => {
  const required = requiredCategories(e);
  if (!required) return supportsExercise(profile, e);
  return required.every((c) => {
    const tags = CATEGORY_TAGS[c];
    if (!tags) return true;
    const bars = c === "barbell" ? e.barTags : undefined;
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

/** Gym Profile bar tags that satisfy an Exercise's barbell category: its hand-verified bar tags, else its listed bar. */
const barsFor = (e: AlternativeCandidate) =>
  e.barTags ?? (e.equipment && CATEGORY_TAGS.barbell.includes(e.equipment) ? [e.equipment] : CATEGORY_TAGS.barbell);

/** Same Equipment categories; a bar on a bench (barbell plus other) is only the same setup when both can use the same bar. */
const sameEquipment = (a: AlternativeCandidate, b: AlternativeCandidate) => {
  if (equipmentKey(a) !== equipmentKey(b)) return false;
  const required = requiredCategories(a);
  const barOnBench = required?.includes("barbell") && required.includes("other");
  return !barOnBench || overlap(barsFor(a), barsFor(b)) > 0;
};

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
  const isSamePattern = (e: T) => e.movementPattern === exercise.movementPattern && !sameEquipment(e, exercise);
  return { samePattern: ranked.filter(isSamePattern), sameMuscles: ranked };
}
