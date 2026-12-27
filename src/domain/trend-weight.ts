import { kg, kgToDisplay, type Kg, type WeightUnit } from "./units";

/** The facts of a Weigh-in that Trend Weight reads: its weight in kg and when it was recorded (epoch ms). */
export interface WeighInInput {
  weightKg: Kg;
  recordedAt: number;
}

/** The Trend Weight on one day that has a Weigh-in, beside the Weigh-in that counts for that day. */
export interface TrendWeightPoint extends WeighInInput {
  trendKg: Kg;
}

/** One Weigh-in on the way to a chart: its local day, and that day's Trend Weight if this is the Weigh-in that counts for it. */
export interface ChartWeighIn {
  /** As `dayNumber` counts it. */
  day: number;
  weightKg: Kg;
  trendKg: Kg | null;
}

/** The days Trend Weight averages over, the day itself included. */
const TREND_DAYS = 7;
const MS_PER_DAY = 86_400_000;

/** The local calendar day of a time, as a count of days, so that days around a clock change are still one apart. */
function dayNumber(time: number): number {
  const date = new Date(time);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / MS_PER_DAY;
}

/** Oldest first; of two recorded at the same time, the one given later stays later. */
const byTime = <T extends WeighInInput>(weighIns: readonly T[]): T[] => [...weighIns].sort((a, b) => a.recordedAt - b.recordedAt);

/** The Weigh-in that counts for each day that has one, its latest, by day and oldest first. */
function latestOfEachDay<T extends WeighInInput>(weighIns: readonly T[]): Map<number, T> {
  const latest = new Map<number, T>();
  for (const weighIn of byTime(weighIns)) latest.set(dayNumber(weighIn.recordedAt), weighIn);
  return latest;
}

/**
 * Trend Weight: a 7-day moving average of Weigh-ins, one point for each day that has one, oldest first. A day with several
 * Weigh-ins counts only its latest. A day without any is left out of the average rather than filled in.
 */
export function trendWeight(weighIns: readonly WeighInInput[]): TrendWeightPoint[] {
  const days = [...latestOfEachDay(weighIns)];
  return days.map(([day, { recordedAt, weightKg }], i) => {
    // One entry a day, so no more than the last `TREND_DAYS` entries can be in the average.
    const window = days.slice(Math.max(0, i + 1 - TREND_DAYS), i + 1).filter(([other]) => other > day - TREND_DAYS);
    const total = window.reduce((sum, [, other]) => sum + other.weightKg, 0);
    return { recordedAt, weightKg, trendKg: kg(total / window.length) };
  });
}

/**
 * Every Weigh-in, oldest first, with the Trend Weight on the one that counts for its day and null on that day's others, so a
 * chart of all Weigh-ins draws the Trend Weight without choosing among them.
 */
export function trendWeightSeries(weighIns: readonly WeighInInput[]): ChartWeighIn[] {
  const latest = latestOfEachDay(weighIns);
  const trend = new Map(trendWeight(weighIns).map((point) => [dayNumber(point.recordedAt), point.trendKg]));
  return byTime(weighIns).map((weighIn) => {
    const day = dayNumber(weighIn.recordedAt);
    return { day, weightKg: weighIn.weightKg, trendKg: latest.get(day) === weighIn ? trend.get(day)! : null };
  });
}

/**
 * How much the Trend Weight changes per week, in kg: the latest Trend Weight against the last one at least 7 days older, scaled
 * to 7 days. Null while the Weigh-ins span less than that.
 */
export function weeklyTrendChangeKg(points: readonly TrendWeightPoint[]): Kg | null {
  const latest = points.at(-1);
  if (!latest) return null;
  const latestDay = dayNumber(latest.recordedAt);
  const before = points.findLast((p) => dayNumber(p.recordedAt) <= latestDay - TREND_DAYS);
  if (!before) return null;
  return kg(((latest.trendKg - before.trendKg) * TREND_DAYS) / (latestDay - dayNumber(before.recordedAt)));
}

/**
 * The body weight on the day of `time`: that of the latest Weigh-in on or before it, in kg; null before the first. A bodyweight
 * Exercise is measured with it, so a past Session keeps the body weight of its own time.
 */
export function bodyWeightKgOn(weighIns: readonly WeighInInput[], time: number): Kg | null {
  return bodyWeightByDay(weighIns)(time);
}

/** Whether the latest Weigh-in is of the week up to the day of `at`: an older rate of change is not this week's. */
export function isRecentWeighIn(latest: Pick<WeighInInput, "recordedAt">, at: number): boolean {
  const recent = new Date(at);
  recent.setDate(recent.getDate() - 7);
  return dateText(latest.recordedAt) >= dateText(recent.getTime());
}

/** `bodyWeightKgOn` for many times: the Weigh-ins are sorted into days once, and each time then finds its day by halving. */
export function bodyWeightByDay(weighIns: readonly WeighInInput[]): (time: number) => Kg | null {
  const days = [...latestOfEachDay(weighIns)];
  return (time) => {
    const day = dayNumber(time);
    let [from, to] = [0, days.length];
    while (from < to) {
      const middle = (from + to) >> 1;
      if (days[middle]![0] <= day) from = middle + 1;
      else to = middle;
    }
    return days[from - 1]?.[1].weightKg ?? null;
  };
}

/** Why a Weigh-in cannot be recorded; empty when it can. `now` is the current time: no Weigh-in is dated after today. */
export function weighInProblems({ weightKg, recordedAt }: WeighInInput, now: number): string[] {
  const problems: string[] = [];
  if (!(Number.isFinite(weightKg) && weightKg > 0)) problems.push("weight must be above 0 kg");
  if (!Number.isFinite(recordedAt)) problems.push("date is not a date");
  else if (dayNumber(recordedAt) > dayNumber(now)) problems.push("date must not be after today");
  return problems;
}

/** The local date of a time as year-month-day, e.g. "2026-03-09". */
export function dateText(time: number): string {
  const date = new Date(time);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/**
 * When a Weigh-in dated `text` (year-month-day) was recorded: now for today, noon of an earlier day. Null for a date that does
 * not exist, is written otherwise or is after today.
 */
export function timeOnDate(text: string, now: number): number | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text.trim());
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const noon = new Date(year, month - 1, day, 12).getTime();
  // A date that does not exist, such as 30 February, rolls over into another one.
  const exists = new Date(noon).getMonth() === month - 1 && new Date(noon).getDate() === day;
  if (!exists || dayNumber(noon) > dayNumber(now)) return null;
  return dayNumber(noon) === dayNumber(now) ? now : noon;
}

/** A weekly change of Trend Weight as the user reads it, e.g. "+0.25 kg per week": in their unit, to two decimal places. */
export function formatWeeklyChange(kgPerWeek: Kg, unit: WeightUnit): string {
  const rounded = Math.round(kgToDisplay(kgPerWeek, unit) * 100) / 100;
  // `|| 0` so that a fall too small to show does not read "-0".
  return `${rounded > 0 ? "+" : ""}${rounded || 0} ${unit} per week`;
}
