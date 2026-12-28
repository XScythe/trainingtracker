import type { CardioLog, Session, SessionExercise } from "../data/sessions";
import { formatDuration as formatCardioDuration } from "../domain/cardio-log";
import { durationText } from "../domain/duration";
import { formatDistance, type WeightUnit } from "../domain/units";

/** The name a Session Exercise is shown under; its id once the Exercise is gone. */
export function exerciseNameOf(exercise: SessionExercise): string {
  return exercise.exerciseName ?? exercise.exerciseId;
}

export const counted = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;

/** What goes with a Session that is deleted, before it is. */
export function sessionDeletionText({ exercises, cardioLogs }: Pick<Session, "exercises" | "cardioLogs">): string {
  const sets = exercises.reduce((n, e) => n + e.setLogs.length, 0);
  const logs = [
    ...(sets > 0 ? [counted(sets, "Set Log")] : []),
    ...(cardioLogs.length > 0 ? [counted(cardioLogs.length, "Cardio Log")] : []),
  ];
  return `${logs.length > 0 ? `This also deletes its ${logs.join(" and ")}. ` : ""}This cannot be undone.`;
}

/** A Session's length in milliseconds, to the minute: "52m", or "1h 5m" from an hour on. */
export function formatDuration(ms: number): string {
  return ms < 30_000 ? durationText(Math.round(ms / 1000)) : durationText(Math.round(ms / 60_000) * 60);
}

/** An epoch-millisecond time, such as a Session's start, as a date the user reads, e.g. "Mon, 2 Mar 2026". */
export function formatDate(time: number): string {
  return new Date(time).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** The month a list of days is headed by, e.g. "March 2026". */
export const monthText = (time: number) => new Date(time).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

/** A moment as its time of day, e.g. "18:05". */
export const timeOfDay = (time: number) => new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** The day and the month alone, for a date not long ago, e.g. "19 Dec". */
export const formatShortDate = (time: number) => new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** A date written year-month-day in full, e.g. "Saturday 26 December 2026". */
export function spokenDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const written = { weekday: "long", day: "numeric", month: "long", year: "numeric" } as const;
  return new Date(year!, month! - 1, day).toLocaleDateString("en-GB", written).replace(",", "");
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
    const time = timeOfDay(startedAt);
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

/** Minutes of cardio as a large number and its unit; one that is not whole has its units within it. */
export function cardioFigure(minutes: number): { value: string; unit?: string } {
  const text = formatCardioDuration(Math.round(minutes * 60));
  const [value = "", unit, ...more] = text.split(" ");
  return unit === undefined || more.length > 0 ? { value: text } : { value, unit };
}

/** One Cardio Log as the user reads it, e.g. "Rowing · 25 min · 4.2 km · moderate"; the distance is left out when none was recorded. */
/** How long the cardio of a Session was in all, e.g. "30 min". */
export const cardioTimeText = (logs: readonly CardioLog[]) => formatCardioDuration(logs.reduce((sum, log) => sum + log.durationSeconds, 0));

export function cardioLogText(log: CardioLog, unit: WeightUnit): string {
  const parts = [log.exerciseName ?? log.exerciseId, formatCardioDuration(log.durationSeconds)];
  if (log.distanceKm !== null) parts.push(formatDistance(log.distanceKm, unit));
  parts.push(log.intensity);
  return parts.join(" · ");
}

/** With a capital, as it starts a line of its own. */
export const sentence = (text: string) => (text.charAt(0).toUpperCase() + text.slice(1)).replace(/^E-z\b/, "E-Z");
