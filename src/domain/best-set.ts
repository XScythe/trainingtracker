import type { LoadType } from "./exercise-enrichment";
import type { Measured } from "./set-prescription";
import type { Kg } from "./units";

type LoggedSet = Measured<"amount"> & { loadKg: Kg | null; loadType: LoadType };

/** What a set counts for against another of its kind: its load by Epley's factor for its reps, less for assistance. */
function strength({ loadKg, loadType, measure, amount }: LoggedSet): number {
  const load = (loadKg ?? 0) * (loadType === "assisted" ? -1 : 1);
  return measure === "reps" && load > 0 ? load * (1 + amount / 30) : load;
}

/**
 * The set to remember an Exercise's last performance by: the strongest, and of equal ones that with the most reps, seconds or
 * distance; the first of them. It only picks what is shown: a Personal Record is decided in `personal-records.ts`.
 */
export function bestSet<S extends LoggedSet>(sets: readonly S[]): S | null {
  return sets.reduce<S | null>((best, set) => {
    if (!best) return set;
    const more = strength(set) - strength(best);
    return more > 0 || (more === 0 && set.amount > best.amount) ? set : best;
  }, null);
}
