export type WeightUnit = "kg" | "lb";

export const WEIGHT_UNITS: readonly WeightUnit[] = ["kg", "lb"];

const LB_PER_KG = 2.2046226218;

export function isWeightUnit(value: unknown): value is WeightUnit {
  return value === "kg" || value === "lb";
}

export function kgToDisplay(kg: number, unit: WeightUnit): number {
  return unit === "kg" ? kg : kg * LB_PER_KG;
}

export function displayToKg(value: number, unit: WeightUnit): number {
  return unit === "kg" ? value : value / LB_PER_KG;
}

/** Stored kg as the user reads it: in their unit, to one decimal place, without trailing zeros. */
export function formatWeight(kg: number, unit: WeightUnit): string {
  return String(Math.round(kgToDisplay(kg, unit) * 10) / 10);
}

/** Slack for float noise in a number typed to a tenth and converted to kg and back. */
const TENTH_SLACK = 1e-6;

/**
 * Whether the user cannot tell `loadKg` from `typedKg`: `typedKg` is a number of kg or lb to one decimal place, as a load is
 * typed, and `loadKg` reads as that number in that unit.
 */
export function readsAsTyped(typedKg: number, loadKg: number): boolean {
  return WEIGHT_UNITS.some((unit) => {
    const tenths = kgToDisplay(typedKg, unit) * 10;
    return Math.abs(tenths - Math.round(tenths)) <= TENTH_SLACK && Math.round(kgToDisplay(loadKg, unit) * 10) === Math.round(tenths);
  });
}

/**
 * The load in kg a load field stands for; null when it is blank. `filledFromKg` is the stored load the field was filled with, if
 * any: while the field still reads as that load is displayed, it is that load itself, since reading its one-decimal display back
 * would change it.
 */
export function enteredLoadKg(text: string, unit: WeightUnit, filledFromKg: number | null): number | null {
  if (text.trim() === "") return null;
  if (filledFromKg !== null && text === formatWeight(filledFromKg, unit)) return filledFromKg;
  return displayToKg(Number(text), unit);
}

export type DistanceUnit = "km" | "mi";

const KM_PER_MILE = 1.609344;

/** The distance unit that goes with the user's weight unit: metric for kg, imperial for lb. */
export function distanceUnitFor(unit: WeightUnit): DistanceUnit {
  return unit === "kg" ? "km" : "mi";
}

export function kmToDisplay(km: number, unit: WeightUnit): number {
  return unit === "kg" ? km : km / KM_PER_MILE;
}

export function displayToKm(value: number, unit: WeightUnit): number {
  return unit === "kg" ? value : value * KM_PER_MILE;
}

/**
 * Stored km as the number the user reads: in their unit, to two decimal places, without trailing zeros. A positive
 * distance that would round to 0 reads "<0.01", so it never reads as none.
 */
export function formatDistanceAmount(km: number, unit: WeightUnit): string {
  const rounded = Math.round(kmToDisplay(km, unit) * 100) / 100;
  return km > 0 && rounded === 0 ? "<0.01" : String(rounded);
}

/** Stored km as the user reads it, with its unit. */
export function formatDistance(km: number, unit: WeightUnit): string {
  return `${formatDistanceAmount(km, unit)} ${distanceUnitFor(unit)}`;
}
