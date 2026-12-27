import { afterEach, describe, expect, it } from "vitest";
import {
  addDays,
  clockText,
  dayOf,
  daysBetween,
  isDay,
  isReminder,
  isTrainingDays,
  nextTrainingDay,
  plannedDay,
  plannedDays,
  pushBackDays,
  reminderMinutes,
  REMINDERS,
  startOf,
  weekdayOf,
} from "./training-days";

const MON_WED_FRI = [0, 2, 4];
// A week of 2026: Monday 28 December to Sunday 3 January.
const MON = "2026-12-28";
const TUE = "2026-12-29";
const WED = "2026-12-30";
const THU = "2026-12-31";
const FRI = "2027-01-01";
const SAT = "2027-01-02";
const NEXT_MON = "2027-01-04";

const planned = (today: string, { trainedToday = false, pushedBackTo = null as string | null, weekdays = MON_WED_FRI } = {}) =>
  plannedDay(weekdays, { today, trainedToday, pushedBackTo });

describe("calendar days", () => {
  it("are counted over the end of a month, a year and a leap day", () => {
    expect(addDays("2026-12-31", 1)).toBe(FRI);
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(daysBetween(MON, NEXT_MON)).toBe(7);
    expect(daysBetween(FRI, THU)).toBe(-1);
  });

  it("start the week on Monday", () => {
    expect([MON, TUE, WED, THU, FRI, SAT, "2027-01-03"].map(weekdayOf)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it.each(["2026-02-30", "2026-13-01", "2026-1-01", "tomorrow", "", null, 20261228])("are not %s", (value) => {
    expect(isDay(value)).toBe(false);
  });

  it("are written the same way back", () => {
    expect(isDay(MON)).toBe(true);
    expect(dayOf(startOf(MON))).toBe(MON);
  });
});

describe("a day where the user is", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it.each([
    ["Pacific/Auckland", TUE],
    ["Europe/Berlin", MON],
    ["America/Los_Angeles", MON],
  ])("is that of the clock there: %s", (tz, day) => {
    process.env.TZ = tz;
    // Midday on Monday in London is already Tuesday in Auckland.
    expect(dayOf(Date.UTC(2026, 11, 28, 12))).toBe(day);
  });

  it("is as long as the clocks make it", () => {
    process.env.TZ = "Europe/Berlin";
    const hours = (day: string) => (startOf(addDays(day, 1)) - startOf(day)) / 3_600_000;
    // Summer time starts on 29 March 2026 and ends on 25 October.
    expect([hours("2026-03-28"), hours("2026-03-29"), hours("2026-10-25")]).toEqual([24, 23, 25]);
    expect(dayOf(startOf("2026-03-30") - 1)).toBe("2026-03-29");
    expect(nextTrainingDay([0], "2026-03-28")).toBe("2026-03-30");
  });
});

describe("Training Days", () => {
  it.each([
    [{ weekdays: [], time: 0 }],
    [{ weekdays: [7], time: 0 }],
    [{ weekdays: [-1], time: 0 }],
    [{ weekdays: [0.5], time: 0 }],
    [{ weekdays: [2, 0], time: 0 }],
    [{ weekdays: [1, 1], time: 0 }],
    [{ weekdays: [0], time: 1440 }],
    [{ weekdays: [0], time: -1 }],
    [{ weekdays: [0], time: 0.5 }],
  ])("are not %j", (trainingDays) => {
    expect(isTrainingDays(trainingDays)).toBe(false);
  });

  it("are weekdays in order with a time of day", () => {
    expect(isTrainingDays({ weekdays: [0, 6], time: 1439 })).toBe(true);
  });

  it("say their time on a 24 hour clock", () => {
    expect([0, 65, 1080, 1439].map(clockText)).toEqual(["00:00", "01:05", "18:00", "23:59"]);
  });
});

describe("the Planned Day", () => {
  it("is today on a Training Day with nothing done yet", () => {
    expect(planned(MON).day).toBe(MON);
  });

  it("is the next Training Day on any other, over the end of the week", () => {
    expect(planned(TUE).day).toBe(WED);
    expect(planned(SAT).day).toBe(NEXT_MON);
  });

  it("is the next Training Day once a Session was done today", () => {
    expect(planned(MON, { trainedToday: true }).day).toBe(WED);
    expect(planned(MON, { trainedToday: true, weekdays: [0] }).day).toBe(NEXT_MON);
  });

  it("moves on by itself when its day went by without the workout", () => {
    expect(planned(MON).day).toBe(MON);
    expect(planned(TUE).day).toBe(WED);
  });

  it("is the day it was pushed back to, and says which it was", () => {
    expect(planned(MON, { pushedBackTo: TUE })).toEqual({ day: TUE, usualDay: MON });
    expect(planned(TUE, { pushedBackTo: TUE })).toEqual({ day: TUE, usualDay: WED });
  });

  it("stays pushed back over a Training Day in between", () => {
    expect(planned(WED, { pushedBackTo: THU }).day).toBe(THU);
  });

  it("is a usual one again once the day it was pushed back to went by, or saw another Session", () => {
    expect(planned(WED, { pushedBackTo: TUE }).day).toBe(WED);
    expect(planned(TUE, { pushedBackTo: TUE, trainedToday: true }).day).toBe(WED);
  });
});

describe("the days planned after it", () => {
  it("are the usual ones, up to the last asked for", () => {
    expect(plannedDays(MON_WED_FRI, MON, FRI)).toEqual([MON, WED, FRI]);
    expect(plannedDays(MON_WED_FRI, NEXT_MON, FRI)).toEqual([]);
  });

  it("stay where they are when the workout before them is pushed back", () => {
    expect(plannedDays(MON_WED_FRI, TUE, FRI)).toEqual([TUE, WED, FRI]);
  });

  it("give way to one pushed back onto a Training Day or past it", () => {
    expect(plannedDays(MON_WED_FRI, WED, FRI)).toEqual([WED, FRI]);
    expect(plannedDays(MON_WED_FRI, THU, FRI)).toEqual([THU, FRI]);
  });
});

describe("where a workout can be pushed back to", () => {
  it("is one day, two days and the next Training Day, each once", () => {
    expect(pushBackDays(MON_WED_FRI, MON)).toEqual([TUE, WED]);
    expect(pushBackDays([0, 3], MON)).toEqual([TUE, WED, THU]);
    expect(pushBackDays([0], MON)).toEqual([TUE, WED, NEXT_MON]);
  });
});

describe("the Reminder", () => {
  it("comes from three hours before to the time itself, or not at all", () => {
    expect(REMINDERS.map(reminderMinutes)).toEqual([null, 0, 30, 60, 120, 180]);
    expect(isReminder("2h")).toBe(true);
    expect(isReminder("toString")).toBe(false);
  });
});
