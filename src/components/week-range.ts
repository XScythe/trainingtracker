const day = (time: number) => new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** What the week a Weekly Review is of is called, with its first and last day, e.g. "Last week · 2 Mar – 8 Mar". */
export function lastWeekText(weekStart: number): string {
  const first = new Date(weekStart);
  const last = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 6);
  return `Last week · ${day(weekStart)} – ${day(last.getTime())}`;
}
