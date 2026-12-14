import { EQUIPMENT_CATEGORY_TAGS, requiredEquipmentOf } from "./exercise-metadata";
import type { LoadType } from "./exercise-enrichment";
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

/** Totals this close are one physical load: far below any plate, far above floating-point noise. */
const SAME_LOAD_KG = 1e-9;
/** A display tick is a tenth of the unit, the precision `formatWeight` shows; this is slack for float noise in a typed tick. */
const TICK_SLACK = 1e-6;

/** The Load Types whose set has a Load field a barbell can be loaded for; a bodyweight lift that holds a plate has no bar. */
const BAR_LOAD_TYPES: readonly LoadType[] = ["external", "time"];
const BAR_TAGS = EQUIPMENT_CATEGORY_TAGS.barbell!;

/** What the plate calculator needs to know about an Exercise. */
interface PlateExercise {
  loadType: LoadType;
  equipment: string | null;
  equipmentCategories?: readonly string[];
  barTags?: readonly string[];
  requiredEquipment?: readonly string[];
}

/**
 * Whether plates apply to the Exercise at this Gym Profile: it is loaded on a bar (by its effective requirement, whatever its
 * Load Type's other rules) and the profile has one of the bars it accepts, so a Gym Profile with no bar has no loadable plates.
 */
export function platesApply(profile: { equipment: readonly string[] }, exercise: PlateExercise): boolean {
  if (!BAR_LOAD_TYPES.includes(exercise.loadType)) return false;
  const required = exercise.requiredEquipment ?? requiredEquipmentOf(exercise);
  return required.some((tag) => BAR_TAGS.includes(tag) && profile.equipment.includes(tag));
}

/** One way to stack plates: how many of each size, heaviest size first. */
interface Stack {
  counts: number[];
  plates: number;
  perSideKg: number;
}

/** Fewer plates; on a tie the heavier plates first, which is the larger count of the first size where the stacks differ. */
function better(a: Stack, b: Stack): boolean {
  // Stryker disable next-line EqualityOperator: the counts differ here, so <= is <
  if (a.plates !== b.plates) return a.plates < b.plates;
  // Stryker disable next-line EqualityOperator: one step past the end compares 0 with 0
  for (let i = 0; i < a.counts.length; i++) {
    const mine = a.counts[i] ?? 0;
    const other = b.counts[i] ?? 0;
    // Stryker disable next-line EqualityOperator: the two differ here, so >= is >
    if (mine !== other) return mine > other;
  }
  // Stryker disable next-line BooleanLiteral: not reached, as two stacks always differ in a count
  return false;
}

/** The plate sizes owned, heaviest first, a size listed twice counted once with its pairs added. */
function sizesOwned(plates: GymProfileSettings["plates"]): { weightKg: number; pairs: number }[] {
  const sizes: { weightKg: number; pairs: number }[] = [];
  // Stryker disable next-line EqualityOperator: a size with no pairs or no weight is never part of a stack of fewest plates
  for (const { weightKg, pairs } of plates.filter((p) => p.pairs > 0 && p.weightKg > 0).sort((a, b) => b.weightKg - a.weightKg)) {
    const same = sizes.find((s) => Math.abs(s.weightKg - weightKg) <= SAME_LOAD_KG);
    if (same) same.pairs += pairs;
    else sizes.push({ weightKg, pairs });
  }
  return sizes;
}

/**
 * Each physical load the bar and plates make, ascending, with its stack of fewest plates (heavier plates first on a tie).
 * The work follows the distinct totals reachable per side, one best stack each, not every combination of plates.
 */
function enumerateLoads({ barbellKg, plates }: Pick<GymProfileSettings, "barbellKg" | "plates">): PlateLoad[] {
  const sizes = sizesOwned(plates);
  let stacks = new Map<number, Stack>([[0, { counts: [], plates: 0, perSideKg: 0 }]]);
  for (const { weightKg, pairs } of sizes) {
    const next = new Map<number, Stack>();
    for (const stack of stacks.values()) {
      for (let count = 0; count <= pairs; count++) {
        const grown: Stack = {
          counts: [...stack.counts, count],
          plates: stack.plates + count,
          perSideKg: stack.perSideKg + count * weightKg,
        };
        const key = Math.round(grown.perSideKg / SAME_LOAD_KG);
        const kept = next.get(key);
        if (!kept || better(grown, kept)) next.set(key, grown);
      }
    }
    stacks = next;
  }
  // A key boundary can split totals that differ by float noise; merge neighbours within the tolerance, keeping the better stack.
  const ascending = [...stacks.values()].sort((a, b) => a.perSideKg - b.perSideKg);
  const distinct: Stack[] = [];
  for (const stack of ascending) {
    const last = distinct.at(-1);
    if (!last || stack.perSideKg - last.perSideKg > SAME_LOAD_KG) distinct.push(stack);
    else if (better(stack, last)) distinct[distinct.length - 1] = stack;
  }
  return distinct.map((stack) => ({
    totalKg: barbellKg + 2 * stack.perSideKg,
    perSide: stack.counts.flatMap((count, i) => {
      const size = sizes[i];
      // Stryker disable next-line ConditionalExpression: every count has its size
      return count > 0 && size !== undefined ? [{ weightKg: size.weightKg, count }] : [];
    }),
  }));
}

/** The last inventory worked out, so typing a load recalculates nothing while the bar and plates are unchanged. */
let lastInventory: { key: string; loads: PlateLoad[] } | null = null;

function loadsFor(profile: Pick<GymProfileSettings, "barbellKg" | "plates">): PlateLoad[] {
  const key = JSON.stringify([profile.barbellKg, profile.plates.map((p) => [p.weightKg, p.pairs])]);
  // Stryker disable next-line ConditionalExpression: the cache only saves time
  if (lastInventory?.key !== key) lastInventory = { key, loads: enumerateLoads(profile) };
  return lastInventory.loads;
}

/**
 * The plates per side that make `targetKg` on the Gym Profile's bar, or, when they can't, the nearest
 * loadable loads below and above it. Plates are never used beyond the pairs the profile owns.
 *
 * Without `unit` the target is a physical load: exact only when a load's total is the target. With the `unit` it was typed
 * in, it is also matched at the precision the user reads, a tenth of the unit: a typed value equal to a load's displayed
 * weight is that load, and the neighbours differ from the target both physically and in their displayed weight.
 */
export function plateCalculator(
  profile: Pick<GymProfileSettings, "barbellKg" | "plates">,
  targetKg: number,
  unit?: WeightUnit,
): PlateCalculation {
  const loads = loadsFor(profile);
  const typedTicks = unit ? kgToDisplay(targetKg, unit) * 10 : null;
  const tickOf = (load: PlateLoad) => Math.round(kgToDisplay(load.totalKg, unit!) * 10);
  const displayedAsTyped = (load: PlateLoad) =>
    typedTicks !== null && Math.abs(typedTicks - Math.round(typedTicks)) <= TICK_SLACK && tickOf(load) === Math.round(typedTicks);
  const exactLoads = loads.filter((l) => Math.abs(l.totalKg - targetKg) <= SAME_LOAD_KG || displayedAsTyped(l));
  if (exactLoads.length > 0) {
    // Several loads can read the same; the one nearest the typed value, the lighter on a tie.
    const nearest = exactLoads.reduce((best, l) =>
      Math.abs(l.totalKg - targetKg) < Math.abs(best.totalKg - targetKg) - SAME_LOAD_KG ? l : best,
    );
    return { kind: "exact", load: nearest };
  }
  // Stryker disable next-line EqualityOperator,ArithmeticOperator: a load equal to the target, or reading as it, has returned above
  const below = loads.findLast((l) => l.totalKg < targetKg && (typedTicks === null || tickOf(l) < typedTicks - TICK_SLACK));
  // Stryker disable next-line EqualityOperator,ArithmeticOperator: a load equal to the target, or reading as it, has returned above
  const above = loads.find((l) => l.totalKg > targetKg && (typedTicks === null || tickOf(l) > typedTicks + TICK_SLACK));
  return { kind: "unloadable", below: below ?? null, above: above ?? null };
}

/** A plate's weight in the user's unit to two decimal places, so a 1.25 kg plate is not read as 1.3. */
const plateWeight = (kg: number, unit: WeightUnit) => String(Math.round(kgToDisplay(kg, unit) * 100) / 100);

/** The plates per side as the user reads them, e.g. "2 × 20 + 5 kg per side", or "Bar only". */
export function describePlateLoad({ perSide }: PlateLoad, unit: WeightUnit): string {
  if (perSide.length === 0) return "Bar only";
  const plates = perSide.map(({ weightKg, count }) => `${count > 1 ? `${count} × ` : ""}${plateWeight(weightKg, unit)}`);
  return `${plates.join(" + ")} ${unit} per side`;
}
