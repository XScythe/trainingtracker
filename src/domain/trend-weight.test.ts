import { describe, expect, it } from "vitest";
import {
  bodyWeightKgOn,
  dateText,
  formatWeeklyChange,
  timeOnDate,
  trendWeight,
  trendWeightSeries,
  weeklyTrendChangeKg,
  weighInProblems,
} from "./trend-weight";
import { displayToKg, formatWeight, kg } from "./units";

/** Local time on a day of March 2026; days past 31 run on into April. */
const at = (day: number, hour = 8) => new Date(2026, 2, day, hour).getTime();
const weighIn = (day: number, weightKg: number, hour = 8) => ({ recordedAt: at(day, hour), weightKg: kg(weightKg) });

const trends = (...weighIns: ReturnType<typeof weighIn>[]) => trendWeight(weighIns).map((p) => p.trendKg);

describe("Trend Weight", () => {
  it("is nothing without Weigh-ins", () => {
    expect(trendWeight([])).toEqual([]);
  });

  it("of a single Weigh-in is that Weigh-in", () => {
    expect(trendWeight([weighIn(1, 80)])).toEqual([{ recordedAt: at(1), weightKg: 80, trendKg: 80 }]);
  });

  it("averages the Weigh-ins of the 7 days ending on each day", () => {
    const week = [1, 2, 3, 4, 5, 6, 7].map((day) => weighIn(day, 79 + day));
    expect(trends(...week)).toEqual([80, 80.5, 81, 81.5, 82, 82.5, 83]);
    // The 8th day's window no longer holds the 1st: (81 + … + 86 + 87) / 7.
    expect(trends(...week, weighIn(8, 87))[7]).toBe(84);
  });

  it("with gaps averages only the days that have a Weigh-in, filling none in", () => {
    expect(trends(weighIn(1, 80), weighIn(4, 82))).toEqual([80, 81]);
    // The 7th still reaches back to the 1st; the 8th no longer does.
    expect(trends(weighIn(1, 80), weighIn(7, 82))[1]).toBe(81);
    expect(trends(weighIn(1, 80), weighIn(8, 82))[1]).toBe(82);
    expect(trends(weighIn(1, 80), weighIn(30, 90))[1]).toBe(90);
  });

  it("counts only the latest Weigh-in of a day, whatever order they come in", () => {
    const points = trendWeight([weighIn(2, 81, 20), weighIn(2, 83, 7), weighIn(1, 80), weighIn(2, 82, 12)]);
    expect(points).toEqual([
      { recordedAt: at(1), weightKg: 80, trendKg: 80 },
      { recordedAt: at(2, 20), weightKg: 81, trendKg: 80.5 },
    ]);
  });

  it("counts the later of two Weigh-ins recorded at the same time", () => {
    expect(trends(weighIn(1, 80), weighIn(1, 81))).toEqual([81]);
  });

  it("takes a day to be a local calendar day, from just after midnight to just before the next", () => {
    expect(trendWeight([weighIn(1, 80, 0), weighIn(1, 82, 23), weighIn(2, 84, 0)]).map((p) => p.weightKg)).toEqual([82, 84]);
  });
});

describe("Trend Weight series, one entry for each Weigh-in", () => {
  /** Each entry as [days after 1 March, Weigh-in, Trend Weight]. */
  const series = (...weighIns: ReturnType<typeof weighIn>[]) =>
    trendWeightSeries(weighIns).map((p) => [p.day - trendWeightSeries([weighIn(1, 1)])[0].day, p.weightKg, p.trendKg]);

  it("is nothing without Weigh-ins", () => {
    expect(series()).toEqual([]);
  });

  it("puts a day's Trend Weight on the Weigh-in that counts for it, the latest, whatever order they come in", () => {
    expect(series(weighIn(2, 81, 20), weighIn(2, 83, 7), weighIn(1, 80), weighIn(2, 82, 12))).toEqual([
      [0, 80, 80],
      [1, 83, null],
      [1, 82, null],
      [1, 81, 80.5],
    ]);
  });

  it("of Weigh-ins recorded at the same time puts it on the one given later", () => {
    expect(series(weighIn(1, 80), weighIn(1, 81))).toEqual([
      [0, 80, null],
      [0, 81, 81],
    ]);
    // Equal weights too: only one of the two carries the Trend Weight.
    expect(series(weighIn(1, 80), weighIn(1, 80))).toEqual([
      [0, 80, null],
      [0, 80, 80],
    ]);
  });

  it("carries exactly the points of the Trend Weight, over days with gaps and a clock change", () => {
    const weighIns = [weighIn(1, 80, 0), weighIn(1, 82, 23), weighIn(28, 84, 23), weighIn(29, 83, 0), weighIn(29, 86, 4), weighIn(40, 85)];
    const carried = trendWeightSeries(weighIns).filter((p) => p.trendKg !== null);
    expect(carried.map((p) => [p.weightKg, p.trendKg])).toEqual(trendWeight(weighIns).map((p) => [p.weightKg, p.trendKg]));
  });
});

describe("weekly rate of Trend Weight change", () => {
  const rate = (...weighIns: ReturnType<typeof weighIn>[]) => weeklyTrendChangeKg(trendWeight(weighIns));

  it("is unknown without Weigh-ins, with one, and with fewer than 7 days between the first and the latest", () => {
    expect(rate()).toBeNull();
    expect(rate(weighIn(1, 80))).toBeNull();
    expect(rate(weighIn(1, 80), weighIn(7, 81))).toBeNull();
    expect(rate(...[1, 2, 3, 4, 5, 6, 7].map((day) => weighIn(day, 80 + day)))).toBeNull();
  });

  it("is the latest Trend Weight less the Trend Weight 7 days before", () => {
    // Trend on the 1st: 80. On the 8th the window is the 2nd to the 8th: only 81.
    expect(rate(weighIn(1, 80), weighIn(8, 81))).toBe(1);
    // 1 kg up each day: trend on the 8th is 84, on the 15th 91.
    expect(rate(...Array.from({ length: 15 }, (_, i) => weighIn(i + 1, 80 + i)))).toBe(7);
  });

  it("is negative when the Trend Weight fell", () => {
    expect(rate(weighIn(1, 80), weighIn(8, 79.5))).toBe(-0.5);
  });

  it("measures from the last Trend Weight at least 7 days old, scaled to a week", () => {
    // No Weigh-in exactly 7 days before the 15th: the 1st is 14 days before, so 2 kg over two weeks.
    expect(rate(weighIn(1, 80), weighIn(15, 82))).toBe(1);
  });
});

describe("Trend Weight across units", () => {
  it("of Weigh-ins entered in lb is stored in kg and reads back as their average in lb", () => {
    const entered = (day: number, lb: number) => weighIn(day, displayToKg(lb, "lb"));
    const points = trendWeight([entered(1, 180), entered(2, 182)]);
    expect(points.map((p) => formatWeight(p.trendKg, "lb"))).toEqual(["180", "181"]);
    expect(points[1].trendKg).toBeCloseTo(82.1, 2);
    expect(points.map((p) => formatWeight(p.weightKg, "kg"))).toEqual(["81.6", "82.6"]);
  });

  it("reads its weekly change in the user's unit, signed, to two decimals", () => {
    expect(formatWeeklyChange(kg(0.25), "kg")).toBe("+0.25 kg per week");
    expect(formatWeeklyChange(kg(-0.5), "kg")).toBe("-0.5 kg per week");
    expect(formatWeeklyChange(displayToKg(-1.2, "lb"), "lb")).toBe("-1.2 lb per week");
    expect(formatWeeklyChange(kg(0.5), "lb")).toBe("+1.1 lb per week");
    expect(formatWeeklyChange(kg(0), "kg")).toBe("0 kg per week");
    expect(formatWeeklyChange(kg(-0.001), "kg")).toBe("0 kg per week");
  });
});

describe("body weight on a day", () => {
  const weighIns = [weighIn(5, 81, 7), weighIn(1, 80), weighIn(5, 82, 21), weighIn(9, 83)];

  it("is the latest Weigh-in on or before that day, at whatever time of the day it was recorded", () => {
    expect(bodyWeightKgOn(weighIns, at(4))).toBe(80);
    expect(bodyWeightKgOn(weighIns, at(5, 6))).toBe(82);
    expect(bodyWeightKgOn(weighIns, at(30))).toBe(83);
  });

  it("is unknown before the first Weigh-in and without any", () => {
    expect(bodyWeightKgOn(weighIns, at(0))).toBeNull();
    expect(bodyWeightKgOn([], at(1))).toBeNull();
  });
});

describe("a Weigh-in's weight and date", () => {
  const now = at(9, 18);

  it("must be above 0 kg and no later than today", () => {
    expect(weighInProblems({ weightKg: kg(80), recordedAt: now }, now)).toEqual([]);
    expect(weighInProblems(weighIn(9, 80, 23), now)).toEqual([]);
    expect(weighInProblems({ weightKg: kg(0), recordedAt: now }, now)).toEqual(["weight must be above 0 kg"]);
    expect(weighInProblems({ weightKg: kg(Number.NaN), recordedAt: now }, now)).toEqual(["weight must be above 0 kg"]);
    expect(weighInProblems({ weightKg: kg(Number.POSITIVE_INFINITY), recordedAt: now }, now)).toEqual(["weight must be above 0 kg"]);
    expect(weighInProblems(weighIn(10, 80), now)).toEqual(["date must not be after today"]);
    expect(weighInProblems({ weightKg: kg(80), recordedAt: Number.NaN }, now)).toEqual(["date is not a date"]);
  });

  it("is dated year-month-day", () => {
    expect(dateText(now)).toBe("2026-03-09");
  });

  it("dated today is recorded now, and dated earlier at noon of that day", () => {
    expect(timeOnDate("2026-03-09", now)).toBe(now);
    expect(timeOnDate(" 2026-03-07 ", now)).toBe(at(7, 12));
    expect(timeOnDate("2026-3-7", now)).toBe(at(7, 12));
  });

  it("has no time for a date that does not exist, is not written year-month-day or is after today", () => {
    for (const text of ["", "today", "07/03/2026", "2026-02-30", "2026-13-01", "2026-03-10"]) expect(timeOnDate(text, now)).toBeNull();
  });
});
