import type { GymProfileSettings } from "./gym-profile";
import { kgToDisplay, type WeightUnit } from "./units";

/** `count` plates of `weightKg` on each end of the bar. */
interface PlateCount {
  weightKg: number;
  count: number;
}

/** A load the bar and plates can make: the plates on each side, heaviest first, and the total in kg. */
export interface PlateLoad {
  totalKg: number;
  perSide: PlateCount[];
}

export type PlateCalculation =
  /** The target can be built exactly. */
  | { kind: "exact"; load: PlateLoad }
  /** It can't: the nearest loads that can, `below` null when the target is under the bar, `above` null when it is beyond every plate. */
  | { kind: "unloadable"; below: PlateLoad | null; above: PlateLoad | null };

/** Loads within this many kg are the same load: a load typed in lb is rounded to one decimal place. */
const SAME_LOAD_KG = 0.025;

/** Each load the plates make with the fewest plates, ties going to the heavier plates; ascending by total. */
function loadablePlateLoads({ barbellKg, plates }: Pick<GymProfileSettings, "barbellKg" | "plates">): PlateLoad[] {
  const heaviestFirst = plates.filter((p) => p.pairs > 0 && p.weightKg > 0).toSorted((a, b) => b.weightKg - a.weightKg);
  let stacks: PlateCount[][] = [[]];
  for (const { weightKg, pairs } of heaviestFirst) {
    stacks = stacks.flatMap((stack) =>
      Array.from({ length: pairs + 1 }, (_, count) => (count === 0 ? stack : [...stack, { weightKg, count }])),
    );
  }
  const plateCount = (stack: PlateCount[]) => stack.reduce((n, p) => n + p.count, 0);
  // Heavier plates first on a tie: compare the stacks plate by plate, heaviest first.
  const heavierFirst = (a: PlateCount[], b: PlateCount[]) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i].weightKg !== b[i].weightKg) return b[i].weightKg - a[i].weightKg;
      if (a[i].count !== b[i].count) return b[i].count - a[i].count;
    }
    return 0;
  };
  const loads: PlateLoad[] = [];
  for (const stack of stacks.toSorted((a, b) => plateCount(a) - plateCount(b) || heavierFirst(a, b))) {
    const totalKg = barbellKg + 2 * stack.reduce((sum, p) => sum + p.count * p.weightKg, 0);
    if (!loads.some((l) => Math.abs(l.totalKg - totalKg) <= SAME_LOAD_KG)) loads.push({ totalKg, perSide: stack });
  }
  return loads.toSorted((a, b) => a.totalKg - b.totalKg);
}

/**
 * The plates per side that make `targetKg` on the Gym Profile's bar, or, when they can't, the nearest
 * loadable loads below and above it. Plates are never used beyond the pairs the profile owns.
 */
export function plateCalculator(profile: Pick<GymProfileSettings, "barbellKg" | "plates">, targetKg: number): PlateCalculation {
  const loads = loadablePlateLoads(profile);
  const exact = loads.find((l) => Math.abs(l.totalKg - targetKg) <= SAME_LOAD_KG);
  if (exact) return { kind: "exact", load: exact };
  return {
    kind: "unloadable",
    below: loads.findLast((l) => l.totalKg < targetKg) ?? null,
    above: loads.find((l) => l.totalKg > targetKg) ?? null,
  };
}

/** A plate's weight in the user's unit to two decimal places, so a 1.25 kg plate is not read as 1.3. */
const plateWeight = (kg: number, unit: WeightUnit) => String(Math.round(kgToDisplay(kg, unit) * 100) / 100);

/** The plates per side as the user reads them, e.g. "2 × 20 + 5 kg per side", or "Bar only". */
export function describePlateLoad({ perSide }: PlateLoad, unit: WeightUnit): string {
  if (perSide.length === 0) return "Bar only";
  const plates = perSide.map(({ weightKg, count }) => `${count > 1 ? `${count} × ` : ""}${plateWeight(weightKg, unit)}`);
  return `${plates.join(" + ")} ${unit} per side`;
}
