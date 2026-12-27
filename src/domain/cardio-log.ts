import type { Km } from "./units";

/** How hard a cardio Exercise felt: the three levels of a Cardio Log. */
export const INTENSITIES = ["easy", "moderate", "vigorous"] as const;

export type Intensity = (typeof INTENSITIES)[number];

/**
 * How to tell an intensity while at it: the talk test of the CDC ("can talk, but not sing", "cannot say more than a few words without
 * pausing for a breath"), https://www.cdc.gov/physical-activity-basics/measuring/index.html. Easy is what is below its moderate.
 */
export const TALK_TEST: Record<Intensity, string> = {
  easy: "You can talk and sing.",
  moderate: "You can talk, but not sing.",
  vigorous: "You can say only a few words before a breath.",
};

function isIntensity(value: unknown): value is Intensity {
  return (INTENSITIES as readonly unknown[]).includes(value);
}

/** A Cardio Log as recorded: duration in seconds, optional distance in km and intensity. */
export interface CardioLogInput {
  durationSeconds: number;
  /** Null when no distance was recorded. */
  distanceKm: Km | null;
  intensity: Intensity;
}

/** Why a Cardio Log cannot be recorded; empty when it can. */
export function cardioLogProblems(c: CardioLogInput): string[] {
  const problems: string[] = [];
  if (!(Number.isInteger(c.durationSeconds) && c.durationSeconds >= 1)) problems.push("duration must be a whole number of seconds from 1");
  if (c.distanceKm !== null && !(c.distanceKm > 0)) problems.push("distance must be above 0 km");
  if (!isIntensity(c.intensity)) problems.push(`unknown intensity: ${String(c.intensity)}`);
  return problems;
}

/** A duration as the user reads it: "25 min", or "25 min 30 s" when it is not a whole number of minutes. In words, as "25m" beside a distance would read as metres. */
export function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return [(minutes > 0 || rest === 0) && `${minutes} min`, rest > 0 && `${rest} s`].filter(Boolean).join(" ");
}
