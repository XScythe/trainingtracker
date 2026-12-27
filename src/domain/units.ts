/**
 * A stored load or body weight, in kg. Only `kg` and the conversions from the user's display unit make one, so a plain number
 * or a number converted for display is a type error where stored kg is expected. Arithmetic on it gives a plain number again.
 */
export type Kg = number & { readonly __unit: "kg" };
/** A stored distance, in km; made and guarded as `Kg` is. */
export type Km = number & { readonly __unit: "km" };

/** A number that already counts kg, such as a data file's or the result of arithmetic on stored loads; never a typed one. */
export const kg = (value: number): Kg => value as Kg;
/** A number that already counts km, as `kg` is for loads. */
export const km = (value: number): Km => value as Km;

export type WeightUnit = "kg" | "lb";

export const WEIGHT_UNITS: readonly WeightUnit[] = ["kg", "lb"];

const LB_PER_KG = 2.2046226218;

export function isWeightUnit(value: unknown): value is WeightUnit {
  return value === "kg" || value === "lb";
}

export function kgToDisplay(load: Kg, unit: WeightUnit): number {
  return unit === "kg" ? load : load * LB_PER_KG;
}

export function displayToKg(value: number, unit: WeightUnit): Kg {
  return kg(unit === "kg" ? value : value / LB_PER_KG);
}

/** The number the user reads for stored kg: in their unit, to one decimal place. Loads are compared with this, as shown. */
export function shownWeight(load: Kg, unit: WeightUnit): number {
  return Math.round(kgToDisplay(load, unit) * 10) / 10;
}

/** Stored kg as the user reads it: in their unit, to one decimal place, without trailing zeros. */
export function formatWeight(load: Kg, unit: WeightUnit): string {
  return String(shownWeight(load, unit));
}

/** A sum of many loads as the user reads it: in their unit, whole, and in thousands, as "103,481". Never for a field to type in. */
export function formatVolume(volume: Kg, unit: WeightUnit): string {
  return String(Math.round(kgToDisplay(volume, unit))).replace(/\B(?=(\d{3})+$)/g, ",");
}

/**
 * The load in kg a load field stands for; null when it is blank. `filledFromKg` is the stored load the field was filled with, if
 * any: while the field still reads as that load is displayed, it is that load itself, since reading its one-decimal display back
 * would change it.
 */
export function enteredLoadKg(text: string, unit: WeightUnit, filledFromKg: Kg | null): Kg | null {
  if (text.trim() === "") return null;
  if (filledFromKg !== null && text === formatWeight(filledFromKg, unit)) return filledFromKg;
  return displayToKg(typedNumber(text), unit);
}

/** How much a number field takes: longer than any load, distance or time, and still one line. */
export const LONGEST_NUMBER = 10;

/** The number a typed field stands for, with a decimal point or comma; NaN when it is blank or not a finite number. */
export function typedNumber(text: string): number {
  const value = text.trim() === "" ? Number.NaN : Number(text.replace(",", "."));
  return Number.isFinite(value) ? value : Number.NaN;
}

export type DistanceUnit = "km" | "mi";

const KM_PER_MILE = 1.609344;

/** The distance unit that goes with the user's weight unit: metric for kg, imperial for lb. */
export function distanceUnitFor(unit: WeightUnit): DistanceUnit {
  return unit === "kg" ? "km" : "mi";
}

export function kmToDisplay(distance: Km, unit: WeightUnit): number {
  return unit === "kg" ? distance : distance / KM_PER_MILE;
}

export function displayToKm(value: number, unit: WeightUnit): Km {
  return km(unit === "kg" ? value : value * KM_PER_MILE);
}

/**
 * Stored km as the number the user reads: in their unit, to two decimal places, without trailing zeros. A positive
 * distance that would round to 0 reads "<0.01", so it never reads as none.
 */
export function formatDistanceAmount(distance: Km, unit: WeightUnit): string {
  const rounded = Math.round(kmToDisplay(distance, unit) * 100) / 100;
  return distance > 0 && rounded === 0 ? "<0.01" : String(rounded);
}

/** Stored km as the user reads it, with its unit. */
export function formatDistance(distance: Km, unit: WeightUnit): string {
  return `${formatDistanceAmount(distance, unit)} ${distanceUnitFor(unit)}`;
}
