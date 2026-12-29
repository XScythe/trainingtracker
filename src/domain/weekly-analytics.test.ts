import { describe, expect, it } from "vitest";
import { describeInZones, inZone } from "./time-zone-testing";
import type { LoadType } from "./exercise-enrichment";
import type { Intensity } from "./cardio-log";
import type { SetType, Side } from "./set-log";
import { measureFor, measured } from "./set-prescription";
import { weeklyAnalytics, weekStart, type AnalyticsExercise, type AnalyticsSession, type TrainedMuscles } from "./weekly-analytics";
import { kg } from "./units";

/** Local time, as the weeks are the lifter's own: month 1 is January. */
const at = (month: number, day: number, hour = 18, minute = 0) => new Date(2026, month - 1, day, hour, minute).getTime();

/** Wednesday of the week of Monday 9 March 2026. */
const NOW = at(3, 11, 12);

const set = (amount = 8, loadKg: number | null = 100, setType: SetType = "working", side: Side | null = null) => ({
  setType,
  amount,
  loadKg,
  side,
});

const exercise = (exerciseId: string, sets: ReturnType<typeof set>[], loadType: LoadType = "external"): AnalyticsExercise => ({
  exerciseId,
  exerciseName: exerciseId,
  loadType,
  setLogs: sets.map((s) => ({
    ...s,
    ...measured(measureFor(loadType), { amount: s.amount }),
    loadKg: s.loadKg === null ? null : kg(s.loadKg),
  })),
});

/** An hour long. */
const session = (
  startedAt: number,
  exercises: AnalyticsExercise[] = [],
  cardioSeconds: number[] = [],
): AnalyticsSession & { endedAt: number } => ({
  startedAt,
  endedAt: startedAt + 3_600_000,
  exercises,
  // No distance recorded, unless a test says otherwise.
  cardioLogs: cardioSeconds.map((durationSeconds) => ({
    durationSeconds,
    distanceKm: null as number | null,
    intensity: "moderate" as Intensity,
  })),
});

const MUSCLES: Record<string, TrainedMuscles> = {
  bench: { primaryMuscles: ["chest"], secondaryMuscles: ["triceps", "shoulders"] },
  dips: { primaryMuscles: ["triceps"], secondaryMuscles: ["chest"] },
  curl: { primaryMuscles: ["biceps"], secondaryMuscles: ["forearms"] },
};

const analyse = (sessions: AnalyticsSession[], now = NOW, bodyWeightKg: number | null = null, firstWeekday: 0 | 6 = 0) =>
  weeklyAnalytics(
    sessions,
    (id) => MUSCLES[id] ?? null,
    now,
    firstWeekday,
    () => (bodyWeightKg === null ? null : kg(bodyWeightKg)),
  );

describe("weeks from Sunday", () => {
  it("count a Sunday to the week after it, not the one before", () => {
    const sunday = new Date(2026, 2, 8, 9).getTime();
    expect(weekStart(sunday, 6)).toBe(new Date(2026, 2, 8).getTime());
    expect(weekStart(sunday - 86_400_000, 6)).toBe(new Date(2026, 2, 1).getTime());
    expect(weekStart(sunday, 0)).toBe(new Date(2026, 2, 2).getTime());
    const sets = [session(sunday, [exercise("bench", [set()])])];
    const chest = (firstWeekday: 0 | 6) =>
      analyse(sets, NOW, null, firstWeekday)
        .weeks.slice(0, 2)
        .map((week) => week.hardSets.find((m) => m.muscle === "chest")?.sets ?? 0);
    expect(chest(6)).toEqual([1, 0]);
    expect(chest(0)).toEqual([0, 1]);
  });
});

describe("the last 12 weeks", () => {
  it("are Monday to Sunday, this week first, with empty weeks kept", () => {
    const { weeks } = analyse([]);
    expect(weeks).toHaveLength(12);
    expect(weeks[0].weekStart).toBe(at(3, 9, 0));
    expect(weeks[1].weekStart).toBe(at(3, 2, 0));
    expect(weeks[11].weekStart).toBe(at(0, 22, 0));
    for (const week of weeks) expect(week).toMatchObject({ hardSets: [], volumeKg: 0, cardioMinutes: 0 });
  });

  it("begin a week at Monday 00:00 and end it with Sunday", () => {
    const { weeks } = analyse([
      session(at(3, 9, 0, 0), [exercise("bench", [set(1, 10)])]),
      session(at(3, 8, 23, 59), [exercise("bench", [set(1, 20)])]),
    ]);
    expect(weeks[0].volumeKg).toBe(10);
    expect(weeks[1].volumeKg).toBe(20);
  });

  it("count from the Sunday of the same week when today is Sunday", () => {
    expect(analyse([], at(3, 15, 23, 59)).weeks[0].weekStart).toBe(at(3, 9, 0));
  });

  it("leave out Sessions older than the 12th week and later than this week", () => {
    const { weeks } = analyse([
      // Month 0 is the December before: Sunday the 21st is a week too old, Monday the 22nd is not.
      session(at(0, 21, 23, 59), [exercise("bench", [set(1, 10)])]),
      session(at(0, 22, 0), [exercise("bench", [set(1, 20)])]),
      session(at(3, 16, 0), [exercise("bench", [set(1, 40)])]),
    ]);
    expect(weeks.map((w) => w.volumeKg)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20]);
  });

  it("put a Session spanning midnight into the week it started in", () => {
    // Sunday 23:30 to Monday 00:30, with a set recorded on each side of midnight.
    const { weeks } = analyse([session(at(3, 8, 23, 30), [exercise("bench", [set(), set()])], [1200])]);
    expect(weeks[0]).toMatchObject({ hardSets: [], volumeKg: 0, cardioMinutes: 0 });
    expect(weeks[1]).toMatchObject({ volumeKg: 1600, cardioMinutes: 20 });
    expect(weeks[1].hardSets[0]).toEqual({ muscle: "chest", sets: 2, primeMoverSets: 2 });
  });
});

describeInZones("the last 12 weeks, where the clocks change", () => {
  it("stay on Monday midnight across a change to summer time", () => {
    inZone("Europe/Berlin", () => {
      // Clocks go forward on Sunday 29 March 2026.
      const { weeks } = analyse([session(at(3, 29, 23, 30), [exercise("bench", [set(1, 10)])])], at(4, 1));
      expect(weeks[0].weekStart).toBe(new Date("2026-03-30T00:00:00+02:00").getTime());
      expect(weeks[1].weekStart).toBe(new Date("2026-03-23T00:00:00+01:00").getTime());
      expect(weeks[1].volumeKg).toBe(10);
    });
  });
});

describe("Hard Sets per muscle", () => {
  it("count a primary muscle 1 and a secondary muscle 0.5, over every Session of the week, most first", () => {
    const { weeks } = analyse([
      session(at(3, 9), [exercise("bench", [set(), set(), set()])]),
      session(at(3, 10), [exercise("dips", [set(), set()], "bodyweight")]),
    ]);
    expect(weeks[0].hardSets).toEqual([
      { muscle: "chest", sets: 4, primeMoverSets: 3 },
      { muscle: "triceps", sets: 3.5, primeMoverSets: 2 },
      { muscle: "shoulders", sets: 1.5, primeMoverSets: 0 },
    ]);
  });

  it("leave out warm-up sets and count drop and failure sets", () => {
    const { weeks } = analyse([
      session(at(3, 9), [exercise("bench", [set(10, 40, "warm-up"), set(8, 80, "drop"), set(8, 80, "failure")])]),
    ]);
    expect(weeks[0].hardSets[0]).toEqual({ muscle: "chest", sets: 2, primeMoverSets: 2 });
    expect(weeks[0].volumeKg).toBe(1280);
  });

  it("count each side of a unilateral set half, so a set done on both sides counts once, and sum both sides' volume", () => {
    const sides = [set(10, 12, "working", "left"), set(10, 12, "working", "right"), set(8, 12, "working", "left")];
    const { weeks } = analyse([session(at(3, 9), [exercise("curl", sides)])]);
    expect(weeks[0].hardSets).toEqual([
      { muscle: "biceps", sets: 1.5, primeMoverSets: 1.5 },
      { muscle: "forearms", sets: 0.75, primeMoverSets: 0 },
    ]);
    expect(weeks[0].volumeKg).toBe(336);
  });

  it("count a muscle listed as both primary and secondary once, as primary", () => {
    const { weeks } = weeklyAnalytics(
      [session(at(3, 9), [exercise("odd", [set()])])],
      () => ({ primaryMuscles: ["lats", "lats"], secondaryMuscles: ["lats"] }),
      NOW,
      0,
    );
    expect(weeks[0].hardSets).toEqual([{ muscle: "lats", sets: 1, primeMoverSets: 1 }]);
  });

  it("count no muscle for an Exercise that no longer exists, but keep its volume", () => {
    const { weeks } = analyse([session(at(3, 9), [exercise("deleted", [set()])])]);
    expect(weeks[0]).toMatchObject({ hardSets: [], volumeKg: 800 });
  });
});

describe("volume", () => {
  it("is load × reps of Hard Sets, per week and per Exercise, heaviest Exercise over the 12 weeks first", () => {
    const { weeks, exercises } = analyse([
      session(at(3, 2), [exercise("curl", [set(10, 20)]), exercise("bench", [set(5, 100)])]),
      session(at(3, 9), [exercise("bench", [set(5, 102.5)])]),
      session(at(3, 10), [exercise("bench", [set(5, 100)])]),
    ]);
    expect(weeks[0].volumeKg).toBe(1012.5);
    expect(weeks[1].volumeKg).toBe(700);
    expect(exercises.map((e) => [e.exerciseId, e.totalKg, e.weeklyKg.slice(0, 3)])).toEqual([
      ["bench", 1512.5, [1012.5, 500, 0]],
      ["curl", 200, [0, 200, 0]],
    ]);
  });

  it("counts body weight for bodyweight and assisted sets when it is known", () => {
    const sessions = [session(at(3, 9), [exercise("dips", [set(10, 5)], "bodyweight"), exercise("pull-up", [set(5, 30)], "assisted")])];
    expect(analyse(sessions, NOW, 80).weeks[0].volumeKg).toBe(1100);
    expect(analyse(sessions).weeks[0].volumeKg).toBe(50);
  });

  it("keeps the Set Logs of an earlier Load Type in a series of their own, as logged", () => {
    const { exercises, weeks } = analyse([
      session(at(3, 2), [exercise("dips", [set(10, 50)])]),
      session(at(3, 9), [exercise("dips", [set(10, 5)], "bodyweight")]),
    ]);
    expect(exercises.map((e) => [e.loadType, e.weeklyKg.slice(0, 2)])).toEqual([
      ["external", [0, 500]],
      ["bodyweight", [50, 0]],
    ]);
    // Their Hard Sets still count: a set trained the muscle however it was measured.
    expect(weeks[1].hardSets[0]).toEqual({ muscle: "triceps", sets: 1, primeMoverSets: 1 });
  });

  it("lists no series for an Exercise with no load × reps, such as a hold or a distance", () => {
    const { exercises, weeks } = analyse([
      session(at(3, 9), [exercise("bench", [set(60, 20)], "time"), exercise("curl", [set(2, null)], "distance")]),
    ]);
    expect(exercises).toEqual([]);
    expect(weeks[0].volumeKg).toBe(0);
    expect(weeks[0].hardSets).toContainEqual({ muscle: "chest", sets: 1, primeMoverSets: 1 });
  });
});

describe("cardio minutes", () => {
  it("sum the durations of the week's Cardio Logs, distance or none", () => {
    const withoutDistance = session(at(3, 9), [], [600, 90]);
    const withDistance = {
      ...session(at(3, 10)),
      cardioLogs: [{ durationSeconds: 1800, distanceKm: 5, intensity: "moderate" as const }],
    };
    const { weeks } = analyse([withoutDistance, withDistance, session(at(3, 2), [], [60])]);
    expect(weeks[0].cardioMinutes).toBe(41.5);
    expect(weeks[1].cardioMinutes).toBe(1);
    expect(weeks[2].cardioMinutes).toBe(0);
  });
});

describe("moderate-equivalent cardio minutes", () => {
  const cardio = (...logs: [number, Intensity][]): AnalyticsSession => ({
    ...session(at(3, 9)),
    cardioLogs: logs.map(([minutes, intensity]) => ({ durationSeconds: minutes * 60, intensity })),
  });

  // The unit of a Goal Profile's cardio range: moderate minutes, vigorous ones double; easy cardio is below moderate.
  it("count a moderate minute once, a vigorous one twice and an easy one not at all", () => {
    const { weeks } = analyse([cardio([20, "moderate"], [15, "vigorous"]), cardio([30, "easy"])]);
    expect(weeks[0]).toMatchObject({ cardioMinutes: 65, moderateCardioMinutes: 50 });
    expect(weeks[1]).toMatchObject({ cardioMinutes: 0, moderateCardioMinutes: 0 });
  });
});
