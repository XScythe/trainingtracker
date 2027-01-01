import { describe, expect, it } from "vitest";
import { km } from "./units";
import {
  estimateLeftSeconds,
  estimateSeconds,
  isExpectedMinutes,
  roughSeconds,
  sessionTime,
  setSeconds,
  type TimedExercise,
  probablyDoneSeconds,
  LEAST_BEFORE_PROBABLY_DONE_SECONDS,
  PROBABLY_DONE_SECONDS_PER_REP,
} from "./session-length";
import type { Measure } from "./set-prescription";

const timed = (id: string, over: Partial<TimedExercise> = {}): TimedExercise => ({
  id,
  supersetId: null,
  sets: 3,
  left: 3,
  setSeconds: 40,
  restSeconds: 120,
  ...over,
});

describe("what sets take", () => {
  it("takes the middle of the range, as it is measured", () => {
    expect(setSeconds({ measure: "reps", min: 8, max: 12 })).toBe(40);
    expect(setSeconds({ measure: "seconds", min: 30, max: 60 })).toBe(45);
    expect(setSeconds({ measure: "km", min: 1, max: 2 })).toBe(540);
  });

  it("adds the sets, the rests between them and setting up", () => {
    // 3 × 40 s, two rests of 120 s and a minute to set up.
    expect(estimateSeconds([timed("a")])).toBe(420);
    // The rest after the first Exercise's last set counts too.
    expect(estimateSeconds([timed("a"), timed("b")])).toBe(960);
    expect(estimateSeconds([])).toBe(0);
  });

  it("rests once a round in a Superset", () => {
    const pair = [timed("a", { supersetId: "s" }), timed("b", { supersetId: "s" })];
    expect(estimateSeconds(pair)).toBe(6 * 40 + 2 * 120 + 2 * 60);
  });

  it("counts only what is left, and sets up nothing that was begun", () => {
    expect(estimateLeftSeconds([timed("a", { left: 1 }), timed("b")])).toBe(40 + 120 + (60 + 120 + 240));
    expect(estimateLeftSeconds([timed("a", { left: 0 })])).toBe(0);
  });
});

describe("the pace", () => {
  const length = { expectedMinutes: 60, allSeconds: 3600, leftSeconds: 1800, planned: true, begun: true };

  it("is on pace within five minutes, or a tenth of a longer Session", () => {
    expect(sessionTime(length, 1800).pace).toBe("on-pace");
    expect(sessionTime(length, 1800 + 360).pace).toBe("on-pace");
    expect(sessionTime(length, 1800 + 361).pace).toBe("long");
    expect(sessionTime(length, 1800 - 361).pace).toBe("quick");
    expect(sessionTime({ ...length, expectedMinutes: 30, allSeconds: 1800, leftSeconds: 900 }, 900 + 301).pace).toBe("long");
  });

  it("goes by the estimate where no length was chosen", () => {
    expect(sessionTime({ ...length, expectedMinutes: null }, 1800)).toEqual({
      expectedSeconds: 3600,
      projectedSeconds: 3600,
      pace: "on-pace",
    });
  });

  it("expects the sets left to take their share of the length chosen", () => {
    // Half the work left of what is estimated at an hour, for a Session chosen to take 90 minutes.
    expect(sessionTime({ ...length, expectedMinutes: 90 }, 2700)).toEqual({
      expectedSeconds: 5400,
      projectedSeconds: 5400,
      pace: "on-pace",
    });
  });

  it("says nothing before the first set", () => {
    expect(sessionTime({ ...length, begun: false }, 5000).pace).toBeNull();
  });

  it("only ever calls a Session built as it goes long, and only against a length chosen", () => {
    const freestyle = { ...length, planned: false, allSeconds: 600, leftSeconds: 0 };
    expect(sessionTime(freestyle, 600).pace).toBe("on-pace");
    expect(sessionTime(freestyle, 4000).pace).toBe("long");
    expect(sessionTime({ ...freestyle, expectedMinutes: null }, 4000)).toMatchObject({ expectedSeconds: null, pace: null });
  });
});

it("takes whole minutes from one, and shows an estimate to five", () => {
  expect([1, 45, 600].every(isExpectedMinutes)).toBe(true);
  expect([0, 1.5, 601, NaN].some(isExpectedMinutes)).toBe(false);
  expect([60, 460, 3500].map(roughSeconds)).toEqual([300, 600, 3600]);
});

describe("when a set is probably done", () => {
  const reps = (amount: number) => ({ measure: "reps" as const, amount });

  it.each([
    ["the longer of 90 s and twice the set: 6–15 reps take 42 s", { measure: "reps" as const, min: 6, max: 15 }, reps(10), 90],
    ["twice a long set of reps: 15–20 take 70 s", { measure: "reps" as const, min: 15, max: 20 }, reps(17), 140],
    [
      "twice a hold: 60–90 s take 75 s",
      { measure: "seconds" as const, min: 60, max: 90 },
      { measure: "seconds" as const, amount: 60 },
      150,
    ],
    ["a hold of exactly 45 s", { measure: "seconds" as const, min: 45, max: 45 }, { measure: "seconds" as const, amount: 45 }, 90],
    ["twice a run: 1 km takes 6 min", { measure: "km" as const, min: km(1), max: km(1) }, { measure: "km" as const, amount: km(1) }, 720],
    ["a carry of 40 m", { measure: "km" as const, min: km(0.04), max: km(0.04) }, { measure: "km" as const, amount: km(0.04) }, 90],
  ])("is %s", (_, prescription, set, seconds) => {
    expect(probablyDoneSeconds(prescription, set)).toBe(seconds);
  });

  it("goes by what the set reads without a Set Prescription, and is 90 s where it reads nothing", () => {
    expect(probablyDoneSeconds(null, reps(8))).toBe(90);
    expect(probablyDoneSeconds(null, reps(30))).toBe(240);
    expect(probablyDoneSeconds(null, { measure: "seconds", amount: 120 })).toBe(240);
    expect(probablyDoneSeconds(null, { measure: "km", amount: km(0.4) })).toBe(288);
    expect(probablyDoneSeconds(null, reps(0))).toBe(90);
    expect(probablyDoneSeconds(null, reps(Number.NaN))).toBe(90);
  });

  it("takes an amount only as its measure counts it, and a distance only in km", () => {
    const plain = [
      // @ts-expect-error A plain number is not a distance.
      probablyDoneSeconds(null, { measure: "km", amount: 40 }),
      // @ts-expect-error Nor where the measure is not yet known to be another.
      probablyDoneSeconds(null, { measure: "km" as Measure, amount: 40 }),
      // @ts-expect-error The same with a Set Prescription to go by.
      probablyDoneSeconds({ measure: "km", min: km(1), max: km(1) }, { measure: "km", amount: 40 }),
    ];
    expect(plain).toHaveLength(3);
  });

  it("grows by the same for each rep beyond the least, which the notification goes by as they are stepped", () => {
    for (let n = 1; n <= 60; n++) {
      const rule = Math.max(LEAST_BEFORE_PROBABLY_DONE_SECONDS, n * PROBABLY_DONE_SECONDS_PER_REP);
      expect(probablyDoneSeconds(null, reps(n))).toBe(rule);
    }
  });
});
