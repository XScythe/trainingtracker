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

const review = (sessions: ReviewSession[], weighIns: { weightKg: number; recordedAt: number }[] = [], now = NOW, firstWeekday: 0 | 6 = 0) =>
  weeklyReview({ sessions, weighIns: weighIns.map((w) => ({ ...w, weightKg: kg(w.weightKg) })), exerciseOf, targets, firstWeekday }, now);

/** Three Sessions of Bench Press, the last in the review week (Monday 2 March); `sets` per Session, oldest first. */
const benchThree = (sets: [ReviewSetLog[], ReviewSetLog[], ReviewSetLog[]]) => [
  session(at(2, 16), "bench", sets[0]),
  session(at(2, 23), "bench", sets[1]),
  session(at(3, 2), "bench", sets[2]),
];

describe("the week a Weekly Review is of", () => {
  it("is the Monday to Sunday week before the one now is in", () => {
    expect(reviewWeekStart(NOW, 0)).toBe(new Date(2026, 2, 2).getTime());
    expect(review([]).weekStart).toBe(new Date(2026, 2, 2).getTime());
  });

  it("changes on Monday 00:00 local time, not before", () => {
    const sundayNight = new Date(2026, 2, 8, 23, 59, 59, 999).getTime();
    const mondayMorning = new Date(2026, 2, 9, 0, 0, 0, 0).getTime();
    expect(reviewWeekStart(sundayNight, 0)).toBe(new Date(2026, 1, 23).getTime());
    expect(reviewWeekStart(mondayMorning, 0)).toBe(new Date(2026, 2, 2).getTime());
  });

  it("runs Sunday to Saturday where a week begins on Sunday", () => {
    expect(review([], [], NOW, 6).weekStart).toBe(new Date(2026, 2, 1).getTime());
    expect(review([session(at(3, 1), "bench", [set(60, 8)])], [], NOW, 6).trained).toBe(true);
    expect(review([session(at(3, 1), "bench", [set(60, 8)])]).trained).toBe(false);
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
      { check: "stall", exerciseId: "bench", name: "Bench Press", text: "No Estimated 1RM or rep progress in its last 3 Sessions" },
    ]);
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

  it("is not judged from each Session's last set alone", () => {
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
  /** The same 60 kg × 8 each Session at `rirs`, and a back-off set at 40 kg gaining a rep each time, so that nothing stalls. */
  const rising = (rirs: (number | null)[]) =>
    benchThree([
      [set(60, 8, rirs[0]), set(40, 15)],
      [set(60, 8, rirs[1]), set(40, 16)],
      [set(60, 8, rirs[2]), set(40, 17)],
    ]);

  it("is suggested when RIR drifts down at the same load over the last 3 Sessions", () => {
    const { deload } = review(rising([3, 2, 1]));
    expect(deload?.reasons).toEqual([
      {
        check: "fatigue",
        exerciseId: "bench",
        name: "Bench Press",
        text: "Reps to spare down from 3 to 1 at the same load and reps over its last 3 Sessions",
      },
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
    const two = (a: number, b: number, back: number) => [set(60, 8, a), set(60, 8, b), set(40, back)];
    // 4, 3, 2 on average, over sets that differ by Session.
    expect(review(benchThree([two(5, 3, 15), two(4, 2, 16), two(3, 1, 17)])).deload?.reasons[0]?.text).toBe(
      "Reps to spare down from 4 to 2 at the same load and reps over its last 3 Sessions",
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
      session(at(2, 16), "bench", [set(40, 10, 5, "warm-up"), set(60, 8, 3), set(50, 10, 4), set(45, 12)]),
      session(at(2, 23), "bench", [set(40, 10, 1, "warm-up"), set(60, 8, 2), set(45, 13)]),
      session(at(3, 2), "bench", [set(40, 10, 0, "warm-up"), set(60, 8, 1), set(45, 14)]),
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

/** The three Sessions the Deload tables below judge, the last in the review week. */
const DAYS = [at(2, 16), at(2, 23), at(3, 2)] as const;
/** A body weight for each of the three, weighed in that morning. */
const bodyWeights = (kgs: readonly number[]) => DAYS.map((day, i) => ({ weightKg: kgs[i] ?? 0, recordedAt: day - 10 * 3_600_000 }));
const sided = (side: "left" | "right", load: number, amount: number, rir: number | null) => ({ ...set(load, amount, rir), side });
const held = (load: number | null, seconds: number, rir: number | null = null) => set(load, seconds, rir, "working", "seconds");

const reasonsOf = (exerciseId: string, sets: ReviewSetLog[][], weights: readonly number[] = []) =>
  review(
    DAYS.map((day, i) => session(day, exerciseId, sets[i] ?? [])),
    weights.length === 0 ? [] : bodyWeights(weights),
  ).deload?.reasons.filter((r) => r.exerciseId === exerciseId);

describe("a Deload for fatigue needs the same work at the same load", () => {
  // [title, exercise, each Session's sets, the body weight of each, whether RIR is down over the same work]
  const cases: [string, string, ReviewSetLog[][], number[], boolean][] = [
    ["external: the same reps at a falling RIR", "bench", [[set(60, 8, 3)], [set(60, 8, 2)], [set(60, 8, 1)]], [], true],
    [
      "external: more reps as RIR falls is 11 implied reps in every Session",
      "bench",
      [[set(60, 8, 3)], [set(60, 9, 2)], [set(60, 10, 1)]],
      [],
      false,
    ],
    ["external: fewer reps as RIR falls is not the same work", "bench", [[set(60, 10, 3)], [set(60, 9, 2)], [set(60, 8, 1)]], [], false],
    ["external: the last Session changed its reps", "bench", [[set(60, 8, 3)], [set(60, 8, 2)], [set(60, 9, 1)]], [], false],
    [
      "external: RIR observed on one side first, then the other",
      "bench",
      [[sided("left", 60, 8, 3)], [sided("right", 60, 8, 2)], [sided("right", 60, 8, 1)]],
      [],
      false,
    ],
    [
      "external: one side's RIR falls while the other's rises",
      "bench",
      [
        [sided("left", 60, 8, 3), sided("right", 60, 8, 1)],
        [sided("left", 60, 8, 2), sided("right", 60, 8, 2)],
        [sided("left", 60, 8, 1), sided("right", 60, 8, 3)],
      ],
      [],
      true,
    ],
    ["external: no RIR in the middle Session", "bench", [[set(60, 8, 3)], [set(60, 8, null)], [set(60, 8, 1)]], [], false],
    [
      "bodyweight: unweighted at the same body weight",
      "pullUp",
      [[set(null, 8, 3)], [set(null, 8, 2)], [set(null, 8, 1)]],
      [80, 80, 80],
      true,
    ],
    [
      "bodyweight: unweighted as the body weight rises, which is a heavier load",
      "pullUp",
      [[set(null, 8, 3)], [set(null, 8, 2)], [set(null, 8, 1)]],
      [80, 81, 82],
      false,
    ],
    [
      "bodyweight: a lighter body weight with added load is the same load moved",
      "pullUp",
      [[set(null, 8, 3)], [set(1, 8, 2)], [set(2, 8, 1)]],
      [80, 79, 78],
      true,
    ],
    [
      "bodyweight: added load growing at a steady body weight is a heavier load",
      "pullUp",
      [[set(null, 8, 3)], [set(2.5, 8, 2)], [set(5, 8, 1)]],
      [80, 80, 80],
      false,
    ],
    [
      "bodyweight: no Weigh-in, so the load is the one entered",
      "pullUp",
      [[set(null, 8, 3)], [set(null, 8, 2)], [set(null, 8, 1)]],
      [],
      true,
    ],
    [
      "assisted: the same assistance at the same body weight",
      "assisted",
      [[set(30, 8, 3)], [set(30, 8, 2)], [set(30, 8, 1)]],
      [80, 80, 80],
      true,
    ],
    [
      "assisted: 50, 51 and 52 kg moved under the same assistance",
      "assisted",
      [[set(30, 8, 3)], [set(30, 8, 2)], [set(30, 8, 1)]],
      [80, 81, 82],
      false,
    ],
    [
      "assisted: less assistance as the body weight falls, 50 kg moved each time",
      "assisted",
      [[set(30, 8, 3)], [set(29, 8, 2)], [set(28, 8, 1)]],
      [80, 79, 78],
      true,
    ],
    [
      "assisted: less assistance at a steady body weight is a heavier load",
      "assisted",
      [[set(30, 8, 3)], [set(25, 8, 2)], [set(20, 8, 1)]],
      [80, 80, 80],
      false,
    ],
    ["time: the same hold at a falling RIR", "plank", [[held(null, 30, 3)], [held(null, 30, 2)], [held(null, 30, 1)]], [], true],
    ["time: longer holds as RIR falls", "plank", [[held(null, 30, 3)], [held(null, 35, 2)], [held(null, 40, 1)]], [], false],
    ["time: the same weighted hold at a falling RIR", "plank", [[held(10, 30, 3)], [held(10, 30, 2)], [held(10, 30, 1)]], [], true],
    ["time: a heavier weighted hold each time", "plank", [[held(10, 30, 3)], [held(12, 30, 2)], [held(14, 30, 1)]], [], false],
  ];

  it.each(cases)("%s", (_, exerciseId, sets, weights, tired) => {
    const fatigue = reasonsOf(exerciseId, sets, weights)?.filter((r) => r.check === "fatigue") ?? [];
    expect(fatigue.length > 0).toBe(tired);
  });

  it("reads the work and the RIR at the shared one among others", () => {
    const sets = (rir: number, back: number) => [set(60, 8, rir), set(60, 10, 3), set(40, back, null)];
    const fatigue = reasonsOf("bench", [sets(3, 15), sets(2, 16), sets(1, 17)])?.filter((r) => r.check === "fatigue");
    expect(fatigue?.map((r) => r.text)).toEqual(["Reps to spare down from 3 to 1 at the same load and reps over its last 3 Sessions"]);
  });
});

describe("a Deload for a stall counts progress at any load the Sessions share", () => {
  const stalled = (exerciseId: string, sets: ReviewSetLog[][], weights: readonly number[] = []) =>
    reasonsOf(exerciseId, sets, weights)?.some((r) => r.check === "stall") ?? false;
  const flat = (...sets: ReviewSetLog[]) => [sets, sets, sets];
  // [title, exercise, each Session's sets, the body weight of each, whether it stalled]
  const cases: [string, string, ReviewSetLog[][], number[], boolean][] = [
    ["external: a flat top set and a flat back-off set", "bench", flat(set(80, 8), set(60, 15)), [], true],
    [
      "external: a flat top set with an Estimated 1RM, a back-off set up a rep",
      "bench",
      [
        [set(80, 8), set(60, 15)],
        [set(80, 8), set(60, 15)],
        [set(80, 8), set(60, 16)],
      ],
      [],
      false,
    ],
    [
      "external: a flat top set beyond 12 reps, a back-off set up a rep",
      "bench",
      [
        [set(80, 15), set(60, 20)],
        [set(80, 15), set(60, 20)],
        [set(80, 15), set(60, 21)],
      ],
      [],
      false,
    ],
    [
      "external: a top set down a rep, a back-off set up a rep",
      "bench",
      [
        [set(80, 8), set(60, 15)],
        [set(80, 8), set(60, 15)],
        [set(80, 7), set(60, 16)],
      ],
      [],
      false,
    ],
    [
      "external: more reps at a load only the later Session did",
      "bench",
      [
        [set(80, 8), set(60, 15)],
        [set(80, 8), set(60, 15)],
        [set(80, 8), set(50, 20)],
      ],
      [],
      true,
    ],
    ["external: improved in the middle and back to where it was", "bench", [[set(60, 15)], [set(60, 16)], [set(60, 15)]], [], false],
    [
      "bodyweight: a flat top set with added load, the unweighted back-off set up a rep",
      "pullUp",
      [
        [set(10, 8), set(null, 15)],
        [set(10, 8), set(null, 15)],
        [set(10, 8), set(null, 16)],
      ],
      [],
      false,
    ],
    [
      "bodyweight: the same at a steady body weight",
      "pullUp",
      [
        [set(10, 8), set(null, 15)],
        [set(10, 8), set(null, 15)],
        [set(10, 8), set(null, 16)],
      ],
      [80, 80, 80],
      false,
    ],
    ["bodyweight: flat at a steady body weight", "pullUp", flat(set(10, 8), set(null, 15)), [80, 80, 80], true],
    [
      "assisted: a flat least assisted set, the more assisted set up a rep",
      "assisted",
      [
        [set(20, 8), set(30, 15)],
        [set(20, 8), set(30, 15)],
        [set(20, 8), set(30, 16)],
      ],
      [],
      false,
    ],
    [
      "assisted: the same at a steady body weight",
      "assisted",
      [
        [set(20, 8), set(30, 15)],
        [set(20, 8), set(30, 15)],
        [set(20, 8), set(30, 16)],
      ],
      [80, 80, 80],
      false,
    ],
    ["assisted: flat", "assisted", flat(set(20, 8), set(30, 15)), [], true],
    [
      "time: a flat weighted hold, the lighter one longer",
      "plank",
      [
        [held(20, 30), held(10, 60)],
        [held(20, 30), held(10, 60)],
        [held(20, 30), held(10, 65)],
      ],
      [],
      false,
    ],
    ["time: flat", "plank", flat(held(20, 30), held(10, 60)), [], true],
    ["time: the same unweighted hold, seconds up", "plank", [[held(null, 30)], [held(null, 30)], [held(null, 35)]], [], false],
  ];

  it.each(cases)("%s", (_, exerciseId, sets, weights, expected) => {
    expect(stalled(exerciseId, sets, weights)).toBe(expected);
  });
});

describe("a Deload for a stall compares every Hard Set at a shared load, side by side and set by set", () => {
  /** A Load Type as the variants below are logged under it: `heavy` a set at its heavier load, `light` one at its lighter. */
  interface Kind {
    exerciseId: string;
    heavy: (amount: number) => ReviewSetLog;
    light: (amount: number) => ReviewSetLog;
    weights: readonly number[];
  }
  const kinds: [string, Kind][] = [
    ["external", { exerciseId: "bench", heavy: (n) => set(80, n), light: (n) => set(60, n), weights: [] }],
    ["bodyweight", { exerciseId: "pullUp", heavy: (n) => set(10, n), light: (n) => set(null, n), weights: [80, 80, 80] }],
    ["bodyweight without a Weigh-in", { exerciseId: "pullUp", heavy: (n) => set(10, n), light: (n) => set(null, n), weights: [] }],
    ["assisted", { exerciseId: "assisted", heavy: (n) => set(20, n), light: (n) => set(30, n), weights: [80, 80, 80] }],
    [
      "bodyweight as the body weight falls",
      { exerciseId: "pullUp", heavy: (n) => set(10, n), light: (n) => set(null, n), weights: [82, 81, 80] },
    ],
    [
      "assisted as the body weight falls",
      { exerciseId: "assisted", heavy: (n) => set(20, n), light: (n) => set(30, n), weights: [82, 81, 80] },
    ],
    ["time-held", { exerciseId: "plank", heavy: (n) => held(20, n), light: (n) => held(10, n), weights: [] }],
  ];

  type Sets = (kind: Kind) => ReviewSetLog[];
  /** Sets at the lighter load: `amounts` in the order they were done. */
  const straight =
    (...amounts: number[]): Sets =>
    (kind) =>
      amounts.map(kind.light);
  /** A held set at the heavier load, then the lighter ones. */
  const backOff =
    (...amounts: number[]): Sets =>
    (kind) => [kind.heavy(8), ...amounts.map(kind.light)];
  const on = (side: "left" | "right", sets: ReviewSetLog[]) => sets.map((log) => ({ ...log, side }));
  /** A unilateral Exercise: the left side's amounts and the right side's, at the lighter load. */
  const sides =
    (left: number[], right: number[]): Sets =>
    (kind) => [...on("left", left.map(kind.light)), ...on("right", right.map(kind.light))];

  // [title, the three Sessions, whether it stalled]
  const variants: [string, [Sets, Sets, Sets], boolean][] = [
    ["later sets up while the first stays flat", [straight(12, 10, 9), straight(12, 11, 10), straight(12, 12, 12)], false],
    ["only the last set up, in the last Session", [straight(12, 10, 9), straight(12, 10, 9), straight(12, 10, 10)], false],
    ["later sets up in the middle Session only", [straight(12, 10, 9), straight(12, 11, 9), straight(12, 10, 9)], false],
    ["a later back-off set up under a heavier set", [backOff(15, 12), backOff(15, 13), backOff(15, 15)], false],
    ["reps traded between sets, the lower one up", [straight(12, 10), straight(12, 10), straight(11, 11)], false],
    ["fewer sets, the best one up", [straight(10, 8), straight(10, 8), straight(11)], false],
    ["a set added that beats the second best", [straight(10, 8), straight(10, 8), straight(10, 8, 10)], false],
    ["a set added at the same load and reps: volume, not reps", [straight(10, 10), straight(10, 10, 10), straight(10, 10, 10, 10)], true],
    ["a lower set added", [straight(10, 10), straight(10, 10), straight(10, 10, 8)], true],
    ["a set dropped, the rest the same", [straight(10, 10, 10), straight(10, 10), straight(10)], true],
    ["the same sets in another order", [straight(12, 10, 9), straight(9, 12, 10), straight(10, 9, 12)], true],
    ["every set flat", [straight(12, 10, 9), straight(12, 10, 9), straight(12, 10, 9)], true],
    ["every set flat or down", [straight(12, 10, 9), straight(12, 10, 8), straight(11, 10, 9)], true],
    ["a warm-up up", [straight(10), straight(10), (k) => [k.light(10), { ...k.light(20), setType: "warm-up" }]], true],
    ["left up while right stays higher", [sides([8], [10]), sides([9], [10]), sides([10], [10])], false],
    ["right up while left stays higher", [sides([10], [8]), sides([10], [8]), sides([10], [9])], false],
    ["a later set of one side up", [sides([10, 8], [10, 10]), sides([10, 8], [10, 10]), sides([10, 9], [10, 10])], false],
    ["one side up while the other goes down", [sides([10], [10]), sides([10], [10]), sides([11], [7])], false],
    ["both sides flat", [sides([8], [10]), sides([8], [10]), sides([8], [10])], true],
    ["one side flat, the other down", [sides([8], [10]), sides([8], [9]), sides([8], [9])], true],
    ["a set added on one side at the same reps", [sides([10], [10]), sides([10, 10], [10]), sides([10, 10], [10])], true],
    ["a side only the later Sessions did", [sides([8], []), sides([8], []), sides([8], [12])], true],
    ["sets without a side, then more reps per side", [straight(8), straight(8), sides([9], [8])], false],
    ["sets without a side, then the same reps per side", [straight(8), straight(8), sides([8], [8])], true],
    ["sides, then more reps without one", [sides([8], [8]), sides([8], [8]), straight(9)], false],
    ["sides, then the same reps without one", [sides([8], [9]), sides([8], [9]), straight(8)], true],
  ];

  describe.each(kinds)("%s", (_, kind) => {
    it.each(variants)("%s", (__, sessions, expected) => {
      const sets = sessions.map((of) => of(kind));
      expect(reasonsOf(kind.exerciseId, sets, kind.weights)?.some((r) => r.check === "stall") ?? false).toBe(expected);
    });
  });

  it.each([
    ["a heavier load", sided("left", 40, 8, null), sided("left", 42.5, 8, null)],
    ["a higher Estimated 1RM at a lighter load", sided("left", 40, 6, null), sided("left", 37.5, 10, null)],
  ])("external: %s on one side is progress while the other side lifts more", (_, before, after) => {
    const right = sided("right", 50, 8, null);
    const stalls = (last: ReviewSetLog) =>
      reasonsOf("bench", [
        [before, right],
        [before, right],
        [last, right],
      ])?.some((r) => r.check === "stall") ?? false;
    expect(stalls(after)).toBe(false);
    expect(stalls(before)).toBe(true);
  });
});

describe("a Deload for a stall compares a load by what was entered where what was moved cannot be", () => {
  /** A Weigh-in on the morning of each Session from the `from`th on, so that the ones before have no body weight. */
  const weighedFrom = (from: number, kgs: readonly number[]) => bodyWeights(kgs).slice(from);
  const stalledAt = (exerciseId: string, sets: ReviewSetLog[][], weighIns: { weightKg: number; recordedAt: number }[]) =>
    review(
      DAYS.map((day, i) => session(day, exerciseId, sets[i] ?? [])),
      weighIns,
    ).deload?.reasons.some((r) => r.check === "stall") ?? false;
  const reps = (load: number | null, ...amounts: number[]) => amounts.map((amount) => [set(load, amount)]);
  // [title, exercise, each Session's sets, the Weigh-ins, whether it stalled]
  const cases: [string, string, ReviewSetLog[][], { weightKg: number; recordedAt: number }[], boolean][] = [
    ["bodyweight: reps up, the first Session before any Weigh-in", "pullUp", reps(null, 8, 9, 10), weighedFrom(1, [80, 80, 80]), false],
    ["bodyweight: reps up beyond 12, the same", "pullUp", reps(null, 15, 16, 17), weighedFrom(1, [80, 80, 80]), false],
    ["bodyweight: added load up, the same", "pullUp", [[set(null, 15)], [set(5, 15)], [set(10, 15)]], weighedFrom(1, [80, 80, 80]), false],
    ["bodyweight: flat, the same", "pullUp", reps(null, 15, 15, 15), weighedFrom(1, [80, 80, 80]), true],
    [
      "bodyweight: reps up beyond 12 as the body weight falls a little",
      "pullUp",
      reps(null, 15, 16, 17),
      bodyWeights([80, 79.8, 79.6]),
      false,
    ],
    ["bodyweight: flat beyond 12 as the body weight rises a little", "pullUp", reps(null, 15, 15, 15), bodyWeights([80, 80.2, 80.4]), true],
    ["bodyweight: reps down beyond 12 as the body weight rises", "pullUp", reps(null, 17, 16, 15), bodyWeights([80, 80.2, 80.4]), true],
    [
      "bodyweight: added load making up for a lighter body",
      "pullUp",
      [[set(null, 15)], [set(1, 15)], [set(2, 15)]],
      bodyWeights([80, 79, 78]),
      true,
    ],
    [
      "bodyweight: added load at a steady body weight",
      "pullUp",
      [[set(null, 15)], [set(5, 15)], [set(10, 15)]],
      bodyWeights([80, 80, 80]),
      false,
    ],
    ["assisted: reps up, the first Session before any Weigh-in", "assisted", reps(30, 15, 16, 17), weighedFrom(1, [80, 80, 80]), false],
    ["assisted: less assistance, the same", "assisted", [[set(30, 15)], [set(25, 15)], [set(20, 15)]], weighedFrom(1, [80, 80, 80]), false],
    [
      "assisted: reps up beyond 12 as the body weight falls a little",
      "assisted",
      reps(30, 15, 16, 17),
      bodyWeights([80, 79.8, 79.6]),
      false,
    ],
    ["assisted: flat beyond 12 as the body weight rises", "assisted", reps(30, 15, 15, 15), bodyWeights([80, 81, 82]), true],
    [
      "assisted: less assistance at a steady body weight",
      "assisted",
      [[set(30, 15)], [set(25, 15)], [set(20, 15)]],
      bodyWeights([80, 80, 80]),
      false,
    ],
  ];

  it.each(cases)("%s", (_, exerciseId, sets, weighIns, expected) => {
    expect(stalledAt(exerciseId, sets, weighIns)).toBe(expected);
  });
});

describe("a Deload needs a qualifying performance of the Exercise in the week", () => {
  const earlier = (exerciseId: string, make: () => ReviewSetLog) =>
    [at(2, 9), at(2, 16), at(2, 23)].map((day) => session(day, exerciseId, [make()]));
  // How the Exercise appears in the week reviewed without a Hard Set of what it is now.
  const variants: [string, (exerciseId: string, other: LoadType, mismatch: ReviewSetLog) => ReviewSession][] = [
    ["a skipped slot", (id) => session(at(3, 3), id, [])],
    ["a warm-up only", (id) => session(at(3, 3), id, [set(20, 10, null, "warm-up")])],
    ["a Load Type it had before", (id, other) => session(at(3, 3), id, [set(60, 8)], { loadType: other })],
    ["a set that counts something else", (id, _, mismatch) => session(at(3, 3), id, [mismatch])],
  ];
  const exercises: [string, () => ReviewSetLog, LoadType, ReviewSetLog][] = [
    ["bench", () => set(60, 8), "bodyweight", held(null, 30)],
    ["pullUp", () => set(null, 8), "external", held(null, 30)],
    ["assisted", () => set(30, 8), "external", held(null, 30)],
    ["plank", () => held(null, 30), "external", set(null, 8)],
  ];

  for (const [exerciseId, make, other, mismatch] of exercises) {
    it.each(variants)(`${exerciseId} with %s in the week, and three flat Sessions before it, is not judged`, (_, variant) => {
      expect(review([...earlier(exerciseId, make), variant(exerciseId, other, mismatch)]).deload).toBeNull();
    });

    it(`${exerciseId} with a Hard Set in the week is judged`, () => {
      const sessions = [...earlier(exerciseId, make), session(at(3, 3), exerciseId, [make()])];
      expect(review(sessions).deload?.reasons.map((r) => r.exerciseId)).toEqual([exerciseId]);
    });
  }

  it("judges the last 3 Sessions it was trained in, not the empty slot after them", () => {
    const sessions = [...earlier("bench", () => set(60, 8)), session(at(3, 3), "bench", []), session(at(3, 4), "curl", [set(20, 10)])];
    expect(review(sessions).deload).toBeNull();
  });

  it("judges an Exercise trained in the week by its other Session of that week", () => {
    const sessions = [...earlier("bench", () => set(60, 8)), session(at(3, 3), "bench", []), session(at(3, 5), "bench", [set(60, 8)])];
    expect(review(sessions).deload?.reasons.map((r) => r.exerciseId)).toEqual(["bench"]);
  });
});

describe("a Weekly Review is ready when its week was trained or has a Trend Weight", () => {
  const weighIn = (weightKg: number, month: number, day: number) => ({ weightKg, recordedAt: at(month, day, 8) });
  const trained = [session(at(3, 3), "bench", [set(60, 8)])];
  // [title, Sessions, Weigh-ins, ready]
  const cases: [string, ReviewSession[], { weightKg: number; recordedAt: number }[], boolean][] = [
    ["nothing at all", [], [], false],
    ["a Session without logs", [session(at(3, 3), "bench", [])], [], false],
    ["only a Session after the week", [session(at(3, 10), "bench", [set(60, 8)])], [], false],
    ["a Session in the week", trained, [], true],
    ["a cardio log only", [session(at(3, 3), "bench", [], { cardio: [{ durationSeconds: 600, intensity: "easy" }] })], [], true],
    ["one Weigh-in in the week: a Trend Weight, no rate", [], [weighIn(80, 3, 3)], true],
    ["one Weigh-in on the Sunday", [], [weighIn(80, 3, 8)], true],
    ["one Weigh-in a week before the end: still near it", [], [weighIn(80, 3, 1)], true],
    ["a pair with a rate in the range", [], [weighIn(80, 2, 23), weighIn(80.3, 3, 2)], true],
    ["a pair with a rate out of the range", [], [weighIn(80, 2, 23), weighIn(83, 3, 2)], true],
    ["only an older Weigh-in", [], [weighIn(80, 2, 20)], false],
    ["only a Weigh-in after the week", [], [weighIn(80, 3, 10)], false],
    ["a Session and a Weigh-in", trained, [weighIn(80, 3, 3)], true],
  ];

  it.each(cases)("%s", (_, sessions, weighIns, ready) => {
    expect(review(sessions, weighIns).ready).toBe(ready);
  });

  it.each(cases)("is ready whenever it has anything to show (%s)", (_, sessions, weighIns) => {
    const { ready, trend, insights, deload, hardSets, trained: wasTrained } = review(sessions, weighIns);
    const hasContent = trend !== null || insights.length > 0 || deload !== null || hardSets.length > 0 || wasTrained;
    expect(ready || !hasContent).toBe(true);
  });

  it("has the Trend Weight Insight of a rate out of the range, with no Session", () => {
    const { insights, ready } = review([], [weighIn(80, 2, 23), weighIn(83, 3, 2)]);
    expect(ready).toBe(true);
    expect(insights.map((i) => i.check)).toEqual(["trend-weight"]);
  });
});

describe("a Hard Set count is of the muscles trained, and of an unknown Exercise's they say nothing", () => {
  it("leaves the standing of every low muscle open while a performed Exercise is unknown, and decides the others", () => {
    const sets = Array.from({ length: 10 }, () => set(60, 8));
    const { hardSets } = review([session(at(3, 3), "bench", sets), session(at(3, 4), "mystery", [set(30, 10)])]);
    expect(hardSets.find((m) => m.muscle === "chest")).toMatchObject({ sets: 10, standing: "within" });
    const open = hardSets.filter((m) => m.standing === null).map((m) => m.muscle);
    expect(open).toContain("hamstrings");
    expect(open).not.toContain("chest");
    expect(hardSets.filter((m) => m.sets === 0).every((m) => m.standing === null)).toBe(true);
  });

  // How the week's other sets are logged, and what the chest (10 sets, or more) and the untrained hamstrings stand at then.
  const chest = (count: number) =>
    session(
      at(3, 3),
      "bench",
      Array.from({ length: count }, () => set(60, 8)),
    );
  const unknown = (day: number, setType: SetType) => session(day, "mystery", [set(30, 10, null, setType)]);
  const standingCases: [string, ReviewSession[], string, string | null][] = [
    ["a count above the range stays above it", [chest(25), unknown(at(3, 4), "working")], "over", null],
    ["a warm-up of an unknown Exercise trained nothing", [chest(10), unknown(at(3, 4), "warm-up")], "within", "under"],
    ["an unknown Exercise of an earlier week says nothing of this one", [chest(10), unknown(at(2, 24), "working")], "within", "under"],
  ];

  it.each(standingCases)("%s", (_, sessions, chestStanding, hamstringsStanding) => {
    const { hardSets } = review(sessions);
    expect(hardSets.find((m) => m.muscle === "chest")?.standing).toBe(chestStanding);
    expect(hardSets.find((m) => m.muscle === "hamstrings")?.standing).toBe(hamstringsStanding);
  });
});
