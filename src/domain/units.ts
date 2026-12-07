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
