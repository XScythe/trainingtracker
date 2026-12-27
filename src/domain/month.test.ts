import { describe, expect, it } from "vitest";
import { addMonths, monthOf, weeksOf } from "./month";

describe("weeksOf", () => {
  it("lays a month out in weeks from Monday, with room for the days beside it", () => {
    const weeks = weeksOf({ year: 2026, month: 12 }, 0);
    expect(weeks).toHaveLength(5);
    expect(weeks[0]).toEqual([null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(weeks[4]).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", null, null, null]);
  });

  it("lays it out in weeks from Sunday", () => {
    const weeks = weeksOf({ year: 2026, month: 12 }, 6);
    expect(weeks[0]).toEqual([null, null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(weeks[1][0]).toBe("2026-12-06");
  });

  it("fills four weeks exactly, and needs six for a month that begins late", () => {
    expect(weeksOf({ year: 2027, month: 2 }, 0)).toHaveLength(4);
    expect(weeksOf({ year: 2026, month: 8 }, 0)).toHaveLength(6);
  });

  it("knows a leap day", () => {
    expect(weeksOf({ year: 2028, month: 2 }, 0).flat()).toContain("2028-02-29");
    expect(weeksOf({ year: 2026, month: 2 }, 0).flat()).not.toContain("2026-02-29");
  });
});

describe("addMonths", () => {
  it("goes over the end of a year either way", () => {
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
    expect(addMonths(monthOf("2026-03-09"), 2)).toEqual({ year: 2026, month: 5 });
  });
});
