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
