import type { CardioLog } from "../data/sessions";
import { formatDuration as formatCardioDuration } from "../domain/cardio-log";
import { formatDistance, type WeightUnit } from "../domain/units";

/** Milliseconds as "52 min", or "1 h 05 min" from an hour on. */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/** An epoch-millisecond start time as a date the user reads, e.g. "Mon, 2 Mar 2026". */
export function formatSessionDate(startedAt: number): string {
  return new Date(startedAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** One Cardio Log as the user reads it, e.g. "Rowing · 25 min · 4.2 km · moderate"; the distance is left out when none was recorded. */
export function cardioLogText(log: CardioLog, unit: WeightUnit): string {
  const parts = [log.exerciseName ?? log.exerciseId, formatCardioDuration(log.durationSeconds)];
  if (log.distanceKm !== null) parts.push(formatDistance(log.distanceKm, unit));
  parts.push(log.intensity);
  return parts.join(" · ");
}
