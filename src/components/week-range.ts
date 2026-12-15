const day = (time: number) => new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Monday to Sunday of the week starting `weekStart`, e.g. "2 Mar – 8 Mar". */
export function weekRange(weekStart: number): string {
  const monday = new Date(weekStart);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return `${day(weekStart)} – ${day(sunday.getTime())}`;
}
