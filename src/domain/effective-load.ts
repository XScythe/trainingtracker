import type { LoadType } from "./exercise-enrichment";

/**
 * The load a set actually moved, in kg, from the load as entered and the lifter's body weight when known.
 * A bodyweight Exercise moves the body weight plus its added load; an assisted one the body weight less its
 * assistance (never below 0). Both are unknown (null) without a body weight, which the Set Log does not
 * store: it keeps only what was entered. Other Load Types move what was entered; null when nothing was.
 */
export function effectiveLoadKg(loadType: LoadType, loadKg: number | null, bodyWeightKg: number | null): number | null {
  switch (loadType) {
    case "bodyweight":
      return bodyWeightKg === null ? null : bodyWeightKg + (loadKg ?? 0);
    case "assisted":
      return bodyWeightKg === null ? null : Math.max(0, bodyWeightKg - (loadKg ?? 0));
    case "external":
    case "time":
    case "distance":
      return loadKg;
  }
}
