import { kg, kgToDisplay, shownWeight, type Kg, type WeightUnit } from "./units";

export interface PlatePair {
  weightKg: Kg;
  pairs: number;
}

export interface GymProfileSettings {
  name: string;
  equipment: string[];
  barbellKg: Kg;
  plates: PlatePair[];
  dumbbellIncrementKg: Kg;
  dumbbellMaxKg: Kg;
  machineStackStepKg: Kg;
  machineStackMaxKg: Kg;
}

export interface GymProfile extends GymProfileSettings {
  id: number;
  active: boolean;
}

export type GymProfilePresetId = "commercial" | "home-dumbbells" | "bodyweight" | "blank";

export interface GymProfilePreset {
  id: GymProfilePresetId;
  label: string;
  settings: GymProfileSettings;
}

/** Equipment a Gym Profile can provide that no library Exercise lists as its equipment. */
export const PULL_UP_BAR = "pull-up bar";

/** Every Equipment value selectable in a Gym Profile, given the library's own equipment values. */
export function gymProfileEquipmentOptions(libraryEquipment: readonly string[]): string[] {
  return [...new Set([...libraryEquipment, PULL_UP_BAR])];
}

const blank: GymProfileSettings = {
  name: "My gym",
  equipment: [],
  barbellKg: kg(20),
  plates: [],
  dumbbellIncrementKg: kg(2.5),
  dumbbellMaxKg: kg(0),
  machineStackStepKg: kg(5),
  machineStackMaxKg: kg(0),
};

const standardPlates: PlatePair[] = [
  { weightKg: kg(25), pairs: 2 },
  { weightKg: kg(20), pairs: 2 },
  { weightKg: kg(15), pairs: 1 },
  { weightKg: kg(10), pairs: 2 },
  { weightKg: kg(5), pairs: 2 },
  { weightKg: kg(2.5), pairs: 2 },
  { weightKg: kg(1.25), pairs: 2 },
];

export const GYM_PROFILE_PRESETS: readonly GymProfilePreset[] = [
  {
    id: "commercial",
    label: "Commercial gym",
    settings: {
      ...blank,
      name: "Commercial gym",
      equipment: ["barbell", "dumbbell", "cable", "machine", "e-z curl bar", "kettlebells", "bands", PULL_UP_BAR, "body only", "other"],
      plates: standardPlates,
      dumbbellMaxKg: kg(50),
      machineStackMaxKg: kg(100),
    },
  },
  {
    id: "home-dumbbells",
    label: "Home dumbbells",
    settings: {
      ...blank,
      name: "Home dumbbells",
      equipment: ["dumbbell", "body only"],
      dumbbellIncrementKg: kg(2),
      dumbbellMaxKg: kg(24),
    },
  },
  {
    id: "bodyweight",
    label: "Bodyweight only",
    settings: { ...blank, name: "Bodyweight only", equipment: ["body only"] },
  },
  { id: "blank", label: "Blank", settings: blank },
];

export function presetSettings(id: GymProfilePresetId): GymProfileSettings {
  const preset = GYM_PROFILE_PRESETS.find((p) => p.id === id);
  if (!preset) throw new RangeError(`unknown preset ${id}`);
  return structuredClone(preset.settings);
}

export interface AchievableLoads {
  barbell: Kg[];
  dumbbell: Kg[];
  machine: Kg[];
}

const EPSILON = 1e-6;
/** Totals this close are one physical load: far below any plate, far above floating-point noise. */
const SAME_LOAD_KG = 1e-9;

function sortedUnique(values: number[]): Kg[] {
  const sorted = values.map((v) => Math.round(v / EPSILON) * EPSILON).sort((a, b) => a - b);
  return sorted.filter((v, i) => i === 0 || v - (sorted[i - 1] ?? v) > EPSILON).map((v) => kg(Number(v.toFixed(6))));
}

/** Maxima are entered to two decimals in kg or lb, so a load may round back to the entered maximum in either unit. */
function matchesMaxAtDisplayPrecision(load: Kg, max: Kg): boolean {
  const atTwoDecimals = (value: Kg, unit: WeightUnit) => kgToDisplay(value, unit).toFixed(2);
  return (
    atTwoDecimals(load, "kg") === atTwoDecimals(max, "kg") ||
    // Stryker disable next-line StringLiteral: every unit but "kg" converts to lb
    atTwoDecimals(load, "lb") === atTwoDecimals(max, "lb")
  );
}

function steps(step: Kg, max: Kg): number[] {
  if (step <= 0 || max <= 0) return [];
  const loads: number[] = [];
  for (let i = 1; i * step <= max + EPSILON || matchesMaxAtDisplayPrecision(kg(i * step), max); i++) loads.push(i * step);
  return loads;
}

/** Each distinct load per side is kept once per plate size, so the work follows the totals reachable, not every combination of plates. */
function barbellLoads(bar: number, plates: PlatePair[]): number[] {
  let perSide = [0];
  for (const { weightKg, pairs } of plates) {
    const next = new Map<number, number>();
    for (const base of perSide) {
      for (let n = 0; n <= pairs; n++) {
        const total = base + n * weightKg;
        const key = Math.round(total / SAME_LOAD_KG);
        if (!next.has(key)) next.set(key, total);
      }
    }
    perSide = [...next.values()];
  }
  return perSide.map((side) => bar + 2 * side);
}

/** Loads in kg reachable with one kind of the profile's ticked Equipment, ascending; only that kind is worked out. */
export function achievableLoadsOf(profile: GymProfileSettings, kind: keyof AchievableLoads): Kg[] {
  const has = (e: string) => profile.equipment.includes(e);
  switch (kind) {
    case "barbell":
      return has("barbell") ? sortedUnique(barbellLoads(profile.barbellKg, profile.plates)) : [];
    case "dumbbell":
      return has("dumbbell") ? sortedUnique(steps(profile.dumbbellIncrementKg, profile.dumbbellMaxKg)) : [];
    case "machine":
      return has("machine") ? sortedUnique(steps(profile.machineStackStepKg, profile.machineStackMaxKg)) : [];
  }
}

/** Loads in kg reachable with the profile's ticked Equipment, ascending. */
export function achievableLoads(profile: GymProfileSettings): AchievableLoads {
  return {
    barbell: achievableLoadsOf(profile, "barbell"),
    dumbbell: achievableLoadsOf(profile, "dumbbell"),
    machine: achievableLoadsOf(profile, "machine"),
  };
}

/**
 * The smallest load increase the profile allows above `loadKg`, or null when none. An increase is heavier and reads as a bigger
 * number in the Session's `unit`: 33.06 lb reads 33.1 lb, as 15 kg does, so 15 kg is no increase on it in lb.
 */
export function nextLoadAbove(profile: GymProfileSettings, loadKg: Kg, kind: keyof AchievableLoads, unit: WeightUnit): Kg | null {
  const shown = shownWeight(loadKg, unit);
  return achievableLoadsOf(profile, kind).find((l) => l > loadKg + EPSILON && shownWeight(l, unit) > shown) ?? null;
}
