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

/**
 * The effective load to show beside a set of an Exercise that moves the body weight, with the load as entered: null for
 * another Load Type, without a body weight, or for a load that cannot be recorded.
 */
export function bodyWeightLoadKg(loadType: LoadType, loadKg: number | null, bodyWeightKg: number | null): number | null {
  if (loadType !== "bodyweight" && loadType !== "assisted") return null;
  if (loadKg !== null && !(loadKg >= 0 && Number.isFinite(loadKg))) return null;
  return effectiveLoadKg(loadType, loadKg, bodyWeightKg);
}
