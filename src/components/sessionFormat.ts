import type { CardioLog, SessionExercise } from "../data/sessions";
import { formatDuration as formatCardioDuration } from "../domain/cardio-log";
import { formatDistance, type WeightUnit } from "../domain/units";

/** The name a Session Exercise is shown under; its id once the Exercise is gone. */
export function exerciseNameOf(exercise: SessionExercise): string {
  return exercise.exerciseName ?? exercise.exerciseId;
}

/** Milliseconds as "52 min", or "1 h 05 min" from an hour on. */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/** An epoch-millisecond time, such as a Session's start, as a date the user reads, e.g. "Mon, 2 Mar 2026". */
export function formatDate(time: number): string {
  return new Date(time).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** A domain day number as a short date, e.g. "2 Mar 2026". */
export function formatDayNumber(day: number): string {
  return new Date(day * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** How many of the `names` are each name. */
const tally = (names: readonly string[]) => names.reduce((n, name) => n.set(name, (n.get(name) ?? 0) + 1), new Map<string, number>());

/**
 * A name for each of the Sessions that none of the others has, by id: the date; with the time when another started that day;
 * and numbered, first started first, when the time is shared too.
 */
export function sessionNames(sessions: readonly { id: string; startedAt: number }[]): Map<string, string> {
  const ordered = [...sessions].sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id));
  const days = tally(ordered.map((s) => formatDate(s.startedAt)));
  const timed = ordered.map(({ id, startedAt }) => {
    const date = formatDate(startedAt);
    const time = new Date(startedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    return { id, name: days.get(date)! > 1 ? `${date} ${time}` : date };
  });
  const shared = tally(timed.map((s) => s.name));
  const numbered = new Map<string, number>();
  return new Map(
    timed.map(({ id, name }) => {
      if (shared.get(name) === 1) return [id, name];
      numbered.set(name, (numbered.get(name) ?? 0) + 1);
      return [id, `${name} (${numbered.get(name)})`];
    }),
  );
}

/** One Cardio Log as the user reads it, e.g. "Rowing · 25 min · 4.2 km · moderate"; the distance is left out when none was recorded. */
export function cardioLogText(log: CardioLog, unit: WeightUnit): string {
  const parts = [log.exerciseName ?? log.exerciseId, formatCardioDuration(log.durationSeconds)];
  if (log.distanceKm !== null) parts.push(formatDistance(log.distanceKm, unit));
  parts.push(log.intensity);
  return parts.join(" · ");
}
