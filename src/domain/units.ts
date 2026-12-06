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

/** Stored km as the user reads it, with its unit: to two decimal places, without trailing zeros. */
export function formatDistance(km: number, unit: WeightUnit): string {
  return `${Math.round(kmToDisplay(km, unit) * 100) / 100} ${distanceUnitFor(unit)}`;
}
