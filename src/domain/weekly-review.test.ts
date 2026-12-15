import { describe, expect, it } from "vitest";
import type { CheckedExercise } from "./best-practice-checks";
import { activeTargets } from "./goal-profile-targets";
import type { Intensity } from "./cardio-log";
import type { LoadType } from "./exercise-enrichment";
import type { SetType } from "./set-log";
import { measured } from "./set-prescription";
import { kg, km } from "./units";
import { reviewWeekStart, weeklyReview, type ReviewSession, type ReviewSetLog } from "./weekly-review";

const targets = activeTargets("Hypertrophy", "intermediate");

const at = (month: number, day: number, hour = 18) => new Date(2026, month - 1, day, hour).getTime();
/** Wednesday 11 March 2026: the last completed week is Monday 2 to Sunday 8 March. */
const NOW = at(3, 11, 12);

const EXERCISES: Record<string, CheckedExercise> = {
  bench: { name: "Bench Press", primaryMuscles: ["chest"], secondaryMuscles: ["triceps"], loadType: "external" },
  curl: { name: "Curl", primaryMuscles: ["biceps"], secondaryMuscles: [], loadType: "external" },
  plank: { name: "Plank", primaryMuscles: ["abdominals"], secondaryMuscles: [], loadType: "time" },
  pullUp: { name: "Pull-Up", primaryMuscles: ["lats"], secondaryMuscles: ["biceps"], loadType: "bodyweight" },
  carry: { name: "Carry", primaryMuscles: ["forearms"], secondaryMuscles: [], loadType: "distance" },
  assisted: { name: "Assisted Pull-Up", primaryMuscles: ["lats"], secondaryMuscles: [], loadType: "assisted" },
};
const exerciseOf = (id: string) => EXERCISES[id] ?? null;

/** A working set of `reps` at `load` kg, or the seconds a time-held Exercise counts. */
const set = (
  load: number | null,
  amount: number,
  rir: number | null = null,
  setType: SetType = "working",
  measure: "reps" | "seconds" = "reps",
) => ({ setType, loadKg: load === null ? null : kg(load), ...measured(measure, { amount }), rir, side: null }) as ReviewSetLog;

const session = (
  startedAt: number,
  exerciseId: string,
  setLogs: ReviewSetLog[],
  extra: Partial<{ loadType: LoadType; cardio: { durationSeconds: number; intensity: Intensity }[] }> = {},
): ReviewSession => ({
  startedAt,
  cardioLogs: extra.cardio ?? [],
  exercises: [
    {
      exerciseId,
      exerciseName: EXERCISES[exerciseId]?.name ?? null,
      loadType: extra.loadType ?? EXERCISES[exerciseId]?.loadType ?? "external",
      setLogs,
      supersetId: null,
      prescription: null,
    },
  ],
});

const review = (sessions: ReviewSession[], weighIns: { weightKg: number; recordedAt: number }[] = [], now = NOW) =>
  weeklyReview({ sessions, weighIns: weighIns.map((w) => ({ ...w, weightKg: kg(w.weightKg) })), exerciseOf, targets }, now);

/** Three Sessions of Bench Press, the last in the review week (Monday 2 March); `sets` per Session, oldest first. */
const benchThree = (sets: [ReviewSetLog[], ReviewSetLog[], ReviewSetLog[]]) => [
  session(at(2, 16), "bench", sets[0]),
  session(at(2, 23), "bench", sets[1]),
  session(at(3, 2), "bench", sets[2]),
];

describe("the week a Weekly Review is of", () => {
  it("is the Monday to Sunday week before the one now is in", () => {
    expect(reviewWeekStart(NOW)).toBe(new Date(2026, 2, 2).getTime());
    expect(review([]).weekStart).toBe(new Date(2026, 2, 2).getTime());
  });

  it("changes on Monday 00:00 local time, not before", () => {
    const sundayNight = new Date(2026, 2, 8, 23, 59, 59, 999).getTime();
    const mondayMorning = new Date(2026, 2, 9, 0, 0, 0, 0).getTime();
    expect(reviewWeekStart(sundayNight)).toBe(new Date(2026, 1, 23).getTime());
    expect(reviewWeekStart(mondayMorning)).toBe(new Date(2026, 2, 2).getTime());
  });

  it("counts a Session of that week, from its first minute to its last, and nothing of the weeks around it", () => {
    const sessions = [
      session(new Date(2026, 2, 1, 23, 59).getTime(), "bench", [set(60, 8), set(60, 8)]),
      session(new Date(2026, 2, 2, 0, 0).getTime(), "bench", [set(60, 8)]),
      session(new Date(2026, 2, 8, 23, 59).getTime(), "bench", [set(60, 8)]),
      session(new Date(2026, 2, 9, 0, 0).getTime(), "bench", [set(60, 8), set(60, 8), set(60, 8)]),
    ];
    expect(review(sessions).hardSets.find((m) => m.muscle === "chest")?.sets).toBe(2);
  });

  it("has nothing logged in a week without a Session", () => {
    expect(review([]).trained).toBe(false);
    expect(review([session(at(3, 9), "bench", [set(60, 8)])]).trained).toBe(false);
    expect(review([session(at(3, 3), "bench", [set(60, 8)])]).trained).toBe(true);
    expect(review([session(at(3, 3), "bench", [], { cardio: [{ durationSeconds: 600, intensity: "easy" }] })]).trained).toBe(true);
    expect(review([session(at(3, 3), "bench", [])]).trained).toBe(false);
  });
});

describe("Hard Sets per muscle against the range", () => {
  it("counts prime-mover sets and says where they stand against the Goal Profile's range, at both ends of it", () => {
    const sets = (n: number) => Array.from({ length: n }, () => set(60, 8));
    const standing = (n: number) => review([session(at(3, 3), "bench", sets(n))]).hardSets.find((m) => m.muscle === "chest");
    expect(standing(9)).toMatchObject({ sets: 9, standing: "under" });
    expect(standing(10)).toMatchObject({ sets: 10, standing: "within" });
    expect(standing(20)).toMatchObject({ sets: 20, standing: "within" });
    expect(standing(21)).toMatchObject({ sets: 21, standing: "over" });
  });

  it("lists the major muscles with 0 when untrained, and leaves out warm-ups", () => {
    const rows = review([session(at(3, 3), "bench", [set(40, 10, null, "warm-up"), set(60, 8)])]).hardSets;
    expect(rows.find((m) => m.muscle === "chest")?.sets).toBe(1);
    expect(rows.find((m) => m.muscle === "hamstrings")).toMatchObject({ sets: 0, standing: "under" });
  });

  it("counts a secondary muscle's sets only as prime-mover sets of the muscles it trains as primary", () => {
    const triceps = review([session(at(3, 3), "bench", [set(60, 8)])]).hardSets.find((m) => m.muscle === "triceps");
    expect(triceps?.sets).toBe(0);
  });

  it("calls no muscle low while a performed Exercise is unknown, since it may have trained it", () => {
    const rows = review([session(at(3, 3), "mystery", [set(60, 8)])]).hardSets;
    expect(rows.find((m) => m.muscle === "hamstrings")).toMatchObject({ sets: 0, standing: null });
  });

  it("states the range", () => {
    expect(review([]).range).toEqual({ min: 10, max: 20 });
  });
});

describe("cardio and Trend Weight of the week", () => {
  it("adds up the cardio minutes and the moderate-equivalent ones", () => {
    const cardio = [
      { durationSeconds: 1800, intensity: "moderate" as const },
      { durationSeconds: 600, intensity: "vigorous" as const },
      { durationSeconds: 1200, intensity: "easy" as const },
    ];
    expect(review([session(at(3, 3), "bench", [set(60, 8)], { cardio })]).cardio).toEqual({ minutes: 60, moderateMinutes: 50 });
  });

  it("gives the Trend Weight at the end of the week and its weekly change", () => {
    const weighIns = [
      { weightKg: 80, recordedAt: at(2, 23, 8) },
      { weightKg: 81, recordedAt: at(3, 2, 8) },
      // After the week: not part of it.
      { weightKg: 90, recordedAt: at(3, 10, 8) },
    ];
    const { trend } = review([], weighIns);
    expect(trend).not.toBeNull();
    // Each Weigh-in is alone in its 7 days, so each is its own Trend Weight.
    expect(trend?.trendKg).toBeCloseTo(81, 6);
    expect(trend?.weeklyChangeKg).toBeCloseTo(1, 6);
    // 1 kg on 81 kg is 1.23 % a week; Hypertrophy intermediate asks for 0.25–0.5.
    expect(trend?.percent).toBe(1.23);
    expect(trend?.standing).toBe("above");
  });

  it("has no rate while the Weigh-ins span less than a week", () => {
    const { trend } = review([], [{ weightKg: 80, recordedAt: at(3, 3, 8) }]);
    expect(trend).toMatchObject({ weeklyChangeKg: null, percent: null, standing: null });
  });

  it("has no Trend Weight when the latest Weigh-in is more than a week before the week's end", () => {
    expect(review([], [{ weightKg: 80, recordedAt: at(2, 20, 8) }]).trend).toBeNull();
    expect(review([]).trend).toBeNull();
  });
});

describe("Insights of the week", () => {
  it("are the Best-Practice Checks of that week, worded for last week", () => {
    const { insights } = review([session(at(3, 3), "bench", [set(60, 8)])]);
    expect(insights.map((i) => i.text)).toContain("chest: 1 Hard Set last week, Hypertrophy target 10–20: add 9");
    expect(insights.every((i) => !i.text.includes("this week"))).toBe(true);
  });

  it("leave out the week's Insights of Sessions after it", () => {
    const { insights } = review([session(at(3, 10), "bench", [set(60, 8)])]);
    expect(insights).toEqual([]);
  });
});

describe("a Deload for stalled Exercises", () => {
  it("is suggested when no Estimated 1RM or rep progress shows across the last 3 Sessions of an Exercise", () => {
    const { deload } = review(benchThree([[set(60, 8)], [set(60, 8)], [set(60, 8)]]));
    expect(deload?.reasons).toEqual([
      { check: "stall", exerciseId: "bench", text: "Bench Press: no Estimated 1RM or rep progress in its last 3 Sessions" },
    ]);
  });

  it("cites its source and says its thresholds are editorial", () => {
    const { deload } = review(benchThree([[set(60, 8)], [set(60, 8)], [set(60, 8)]]));
    expect(deload?.citations.map((c) => c.source)).toEqual(["Bell 2023", "Zourdos 2016"]);
    expect(deload?.note).toBe("editorial");
  });

  it("is not suggested when a later Session lifted more", () => {
    expect(review(benchThree([[set(60, 8)], [set(62.5, 8)], [set(60, 8)]])).deload).toBeNull();
    expect(review(benchThree([[set(60, 8)], [set(60, 8)], [set(62.5, 8)]])).deload).toBeNull();
  });

  it("is not suggested when a later Session did more reps at the same load, or a higher Estimated 1RM with a lighter load", () => {
    expect(review(benchThree([[set(60, 8)], [set(60, 8)], [set(60, 9)]])).deload).toBeNull();
    // 60 × 8 is 76; 55 × 12 is 77.
    expect(review(benchThree([[set(60, 8)], [set(60, 8)], [set(55, 12)]])).deload).toBeNull();
  });

  it("counts the same performance as no progress, and a drop as none either", () => {
    expect(review(benchThree([[set(60, 8)], [set(60, 7)], [set(57.5, 8)]])).deload).not.toBeNull();
  });

  it("is judged from each Session's best set, not its last", () => {
    const sets = [set(60, 8), set(50, 12)];
    expect(review(benchThree([sets, sets, sets])).deload).not.toBeNull();
    expect(review(benchThree([sets, sets, [set(60, 9), set(50, 8)]])).deload).toBeNull();
  });

  it("is not suggested from fewer than 3 Sessions", () => {
    const two = [session(at(2, 23), "bench", [set(60, 8)]), session(at(3, 2), "bench", [set(60, 8)])];
    expect(review(two).deload).toBeNull();
    expect(review([session(at(3, 2), "bench", [set(60, 8)])]).deload).toBeNull();
  });

  it("judges the last 3 Sessions only: an older rise does not count and an earlier plateau is left out", () => {
    const sessions = [
      session(at(2, 2), "bench", [set(40, 8)]),
      session(at(2, 16), "bench", [set(60, 8)]),
      session(at(2, 23), "bench", [set(60, 8)]),
      session(at(3, 2), "bench", [set(60, 8)]),
    ];
    expect(review(sessions).deload).not.toBeNull();
  });

  it("counts only Sessions with Hard Sets of the Exercise, so warm-ups alone are no Session of it", () => {
    const sessions = [
      session(at(2, 16), "bench", [set(60, 8)]),
      session(at(2, 20), "bench", [set(20, 10, null, "warm-up")]),
      session(at(2, 23), "bench", [set(60, 8)]),
      session(at(3, 2), "bench", [set(60, 8)]),
    ];
    expect(review(sessions).deload?.reasons).toHaveLength(1);
    expect(review(sessions.slice(1, 3).concat(sessions[3] ?? [])).deload).toBeNull();
  });

  it("looks only at Sessions up to the week's end, and only at Exercises trained in the week", () => {
    const before = [
      session(at(2, 9), "bench", [set(60, 8)]),
      session(at(2, 16), "bench", [set(60, 8)]),
      session(at(2, 23), "bench", [set(60, 8)]),
    ];
    expect(review(before).deload).toBeNull();
    const after = [...benchThree([[set(60, 8)], [set(60, 8)], [set(60, 8)]]), session(at(3, 10), "bench", [set(80, 8)])];
    expect(review(after).deload).not.toBeNull();
  });

  it("names every stalled Exercise once", () => {
    const both = (startedAt: number) => ({
      ...session(startedAt, "bench", [set(60, 8)]),
      exercises: [...session(startedAt, "bench", [set(60, 8)]).exercises, ...session(startedAt, "curl", [set(20, 10)]).exercises],
    });
    const { deload } = review([both(at(2, 16)), both(at(2, 23)), both(at(3, 2))]);
    expect(deload?.reasons.map((r) => r.exerciseId)).toEqual(["bench", "curl"]);
  });

  it("follows time held by seconds, and a bodyweight Exercise by reps at its added load", () => {
    const hold = (days: [number, number][], seconds: number[]) =>
      days.map(([m, d], i) => session(at(m, d), "plank", [set(null, seconds[i] ?? 0, null, "working", "seconds")]));
    const days: [number, number][] = [
      [2, 16],
      [2, 23],
      [3, 2],
    ];
    expect(review(hold(days, [30, 30, 30])).deload).not.toBeNull();
    expect(review(hold(days, [30, 30, 35])).deload).toBeNull();
    const pull = (reps: number[]) => days.map(([m, d], i) => session(at(m, d), "pullUp", [set(null, reps[i] ?? 0)]));
    expect(review(pull([8, 8, 8])).deload).not.toBeNull();
    expect(review(pull([8, 8, 9])).deload).toBeNull();
  });

  it("reads a less assisted Pull-Up as progress, and a more assisted one as none", () => {
    const days: [number, number][] = [
      [2, 16],
      [2, 23],
      [3, 2],
    ];
    const assisted = (loads: number[]) => days.map(([m, d], i) => session(at(m, d), "assisted", [set(loads[i] ?? 0, 8)]));
    expect(review(assisted([30, 30, 25])).deload).toBeNull();
    expect(review(assisted([30, 30, 35])).deload).not.toBeNull();
  });

  it("goes by reps beyond what an Estimated 1RM is made of", () => {
    expect(review(benchThree([[set(40, 15)], [set(40, 15)], [set(40, 16)]])).deload).toBeNull();
    expect(review(benchThree([[set(40, 15)], [set(40, 15)], [set(40, 15)]])).deload).not.toBeNull();
  });

  it("leaves out Sessions logged under another Load Type than the Exercise has now, and sets that count something else", () => {
    const sessions = [
      session(at(2, 16), "bench", [set(60, 8)], { loadType: "bodyweight" }),
      session(at(2, 23), "bench", [set(60, 8)]),
      session(at(3, 2), "bench", [set(60, 8)]),
    ];
    expect(review(sessions).deload).toBeNull();
  });

  it("is not made of a distance Exercise, which has no reps to progress", () => {
    const carry = (startedAt: number) =>
      session(startedAt, "carry", [{ setType: "working", loadKg: null, ...measured("km", { amount: km(1) }), rir: null, side: null }]);
    expect(review([carry(at(2, 16)), carry(at(2, 23)), carry(at(3, 2))]).deload).toBeNull();
  });
});

describe("a Deload for fatigue", () => {
  /** Progressing every Session, so that nothing stalls: 1 rep more each time. */
  const rising = (rirs: (number | null)[]) => benchThree([[set(60, 8, rirs[0])], [set(60, 9, rirs[1])], [set(60, 10, rirs[2])]]);

  it("is suggested when RIR drifts down at the same load over the last 3 Sessions", () => {
    const { deload } = review(rising([3, 2, 1]));
    expect(deload?.reasons).toEqual([
      { check: "fatigue", exerciseId: "bench", text: "Bench Press: RIR down from 3 to 1 at the same load over its last 3 Sessions" },
    ]);
  });

  it("also when RIR stays where it was after it dropped, if the whole drop is one RIR or more", () => {
    expect(review(rising([3, 1, 1])).deload?.reasons.map((r) => r.check)).toEqual(["fatigue"]);
    expect(review(rising([3, 3, 2])).deload?.reasons.map((r) => r.check)).toEqual(["fatigue"]);
  });

  it("is not suggested when RIR is steady, rises, dips and recovers, or falls by less than 1", () => {
    expect(review(rising([2, 2, 2])).deload).toBeNull();
    expect(review(rising([1, 2, 3])).deload).toBeNull();
    expect(review(rising([3, 1, 2])).deload).toBeNull();
    expect(
      review(
        benchThree([
          [set(60, 8, 2), set(60, 9, 3)],
          [set(60, 9, 2), set(60, 9, 2)],
          [set(60, 10, 2), set(60, 10, 2)],
        ]),
      ).deload,
    ).toBeNull();
  });

  it("averages the RIR of a Session's sets at that load", () => {
    const two = (a: number, b: number, reps: number) => [set(60, reps, a), set(60, reps, b)];
    // 4, 3, 2 on average, over sets that differ by Session.
    expect(review(benchThree([two(5, 3, 8), two(4, 2, 9), two(3, 1, 10)])).deload?.reasons[0]?.text).toBe(
      "Bench Press: RIR down from 4 to 2 at the same load over its last 3 Sessions",
    );
  });

  it("is not suggested without RIR recorded, or when a Session has none at that load", () => {
    expect(review(rising([null, null, null])).deload).toBeNull();
    expect(review(rising([3, null, 1])).deload).toBeNull();
  });

  it("needs the same load in all 3 Sessions", () => {
    const sessions = [
      session(at(2, 16), "bench", [set(60, 8, 3)]),
      session(at(2, 23), "bench", [set(62.5, 8, 2)]),
      session(at(3, 2), "bench", [set(65, 8, 1)]),
    ];
    expect(review(sessions).deload).toBeNull();
  });

  it("finds the load shared by 3 Sessions among others, and ignores warm-ups", () => {
    const sessions = [
      session(at(2, 16), "bench", [set(40, 10, 5, "warm-up"), set(60, 8, 3), set(50, 10, 4)]),
      session(at(2, 23), "bench", [set(40, 10, 1, "warm-up"), set(60, 9, 2)]),
      session(at(3, 2), "bench", [set(40, 10, 0, "warm-up"), set(60, 10, 1)]),
    ];
    expect(review(sessions).deload?.reasons.map((r) => r.check)).toEqual(["fatigue"]);
  });

  it("gives both reasons when an Exercise both stalls and tires", () => {
    const { deload } = review(benchThree([[set(60, 8, 3)], [set(60, 8, 2)], [set(60, 8, 1)]]));
    expect(deload?.reasons.map((r) => r.check)).toEqual(["stall", "fatigue"]);
    expect(deload?.reasons.map((r) => r.exerciseId)).toEqual(["bench", "bench"]);
  });

  it("is not suggested from fewer than 3 Sessions", () => {
    const two = [session(at(2, 23), "bench", [set(60, 8, 3)]), session(at(3, 2), "bench", [set(60, 9, 1)])];
    expect(review(two).deload).toBeNull();
  });
});
