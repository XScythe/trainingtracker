import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, dayOf, nextTrainingDay, plannedDay, plannedDays, pushBackDays, startOf, weekdayOf } from "./training-days";

const day = fc.integer({ min: 0, max: 20_000 }).map((n) => addDays("2000-01-01", n));
const weekdays = fc.uniqueArray(fc.integer({ min: 0, max: 6 }), { minLength: 1 }).map((days) => days.sort((a, b) => a - b));
const situation = fc
  .record({ today: day, trainedToday: fc.boolean(), pushed: fc.option(fc.integer({ min: -10, max: 14 })) })
  .map(({ today, trainedToday, pushed }) => ({ today, trainedToday, pushedBackTo: pushed === null ? null : addDays(today, pushed) }));

describe("Training Days, whatever they are", () => {
  it("name a day by the date on the phone's clock", () => {
    fc.assert(
      fc.property(day, (d) => {
        expect(dayOf(startOf(d))).toBe(d);
      }),
    );
  });

  it("have the next one within a week, on one of the weekdays, with none skipped", () => {
    fc.assert(
      fc.property(weekdays, day, (on, from) => {
        const next = nextTrainingDay(on, from);
        const before = Array.from({ length: 7 }, (_, i) => addDays(from, i)).filter((d) => d < next);
        expect(on).toContain(weekdayOf(next));
        expect(before.length).toBeLessThan(7);
        expect(before.filter((d) => on.includes(weekdayOf(d)))).toEqual([]);
      }),
    );
  });

  it("never plan for a day gone by, nor for one already trained on", () => {
    fc.assert(
      fc.property(weekdays, situation, (on, now) => {
        const { day: planned } = plannedDay(on, now);
        expect(planned >= (now.trainedToday ? addDays(now.today, 1) : now.today)).toBe(true);
      }),
    );
  });

  it("let a push-back move the first workout only, and put no two on a day", () => {
    fc.assert(
      fc.property(weekdays, situation, (on, now) => {
        const { day: planned, usualDay } = plannedDay(on, now);
        const until = addDays(now.today, 40);
        const days = plannedDays(on, planned, until);
        expect(days[0]).toBe(planned);
        expect(new Set(days).size).toBe(days.length);
        expect(days.slice(1)).toEqual(plannedDays(on, usualDay, until).filter((d) => d > planned));
      }),
    );
  });

  it("push back to later days only, the first of them the day after", () => {
    fc.assert(
      fc.property(weekdays, day, (on, from) => {
        const days = pushBackDays(on, from);
        expect(days[0]).toBe(addDays(from, 1));
        expect(days.every((d, i) => i === 0 || d > days[i - 1])).toBe(true);
      }),
    );
  });
});
