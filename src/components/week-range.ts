const day = (time: number) => new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** The first and last day of the week starting `weekStart`, e.g. "2 Mar – 8 Mar". */
export function weekRange(weekStart: number): string {
  const first = new Date(weekStart);
  const last = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 6);
  return `${day(weekStart)} – ${day(last.getTime())}`;
}
