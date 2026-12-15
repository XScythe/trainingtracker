import { describe, expect, it } from "vitest";
import enrichments from "../../assets/exercise-enrichment.json";
import bundledExercises from "../../assets/free-exercise-db/exercises.json";
import {
  programChecks,
  sessionInsights,
  weekInsights,
  type CheckedExercise,
  type CheckedSession,
  type CheckedSlot,
} from "./best-practice-checks";
import type { Intensity } from "./cardio-log";
import { activeTargets, TRAINING_EXPERIENCES, type ActiveTargets, type TrainingExperience } from "./goal-profile-targets";
import { GOAL_PROFILES, type GoalProfile } from "./program";
import type { ExerciseEnrichment } from "./exercise-enrichment";
import { measured, measureFor, type Measure } from "./set-prescription";
import type { SetType, Side } from "./set-log";
import type { WeighInInput } from "./trend-weight";
import { kg, km } from "./units";

/**
 * Hypertrophy, intermediate (the approved tables): reps 6–15, 10–20 Hard Sets per muscle per week, rest 2–3 min, cardio
 * 60–150 moderate minutes, Trend Weight +0.25 to +0.5 % a week.
 */
const targets = activeTargets("Hypertrophy", "intermediate");

const exercise = (overrides: Partial<CheckedExercise> = {}): CheckedExercise => ({
  name: "Bench Press",
  primaryMuscles: ["chest"],
  secondaryMuscles: ["triceps"],
  loadType: "external",
  ...overrides,
});

const EXERCISES: Record<string, CheckedExercise> = {
  bench: exercise(),
  curl: exercise({ name: "Curl", primaryMuscles: ["biceps"], secondaryMuscles: [] }),
  wrist: exercise({ name: "Wrist Curl", primaryMuscles: ["forearms"], secondaryMuscles: [] }),
  rower: exercise({ name: "Rowing", primaryMuscles: ["quadriceps"], loadType: "time" }),
  plank: exercise({ name: "Plank", primaryMuscles: ["abdominals"], secondaryMuscles: [], loadType: "time" }),
};
const exerciseOf = (id: string) => EXERCISES[id] ?? null;

const slot = (
  exerciseId: string,
  overrides: Partial<Omit<CheckedSlot, "measure" | "min" | "max">> = {},
  reps: [number, number] = [8, 12],
) =>
  ({
    exerciseId,
    supersetId: null,
    sets: 3,
    measure: "reps",
    min: reps[0],
    max: reps[1],
    restSeconds: 150,
    ...overrides,
  }) satisfies CheckedSlot;

const project = (slots: CheckedSlot[], goal = targets) => programChecks(slots, exerciseOf, goal);
const muscle = (name: string, slots: CheckedSlot[]) => project(slots).hardSets.find((m) => m.muscle === name);
const textsOf = (slots: CheckedSlot[], check: string) =>
  project(slots)
    .insights.filter((i) => i.check === check)
    .map((i) => i.text);

describe("Hard Sets per muscle of a Program", () => {
  it("adds up the sets of every Exercise Slot for its primary muscles only, and says how many to add under the range", () => {
    const chest = muscle("chest", [slot("bench"), slot("bench", { sets: 4 })]);
    expect(chest).toMatchObject({ sets: 7 });
    expect(chest?.insight).toMatchObject({
      check: "hard-sets",
      standing: "under",
      text: "chest: 7 Hard Sets a week, Hypertrophy target 10–20: add 3",
    });
    // The triceps only assist in a bench press: no prime-mover set, so it is as far under as can be.
    expect(muscle("triceps", [slot("bench")])?.insight?.text).toBe("triceps: 0 Hard Sets a week, Hypertrophy target 10–20: add 10");
  });

  it("gives no Insight within the range, at both ends of it", () => {
    expect(muscle("chest", [slot("bench", { sets: 10 })])).toEqual({
      muscle: "chest",
      sets: 10,
      text: "chest: 10 Hard Sets a week, Hypertrophy target 10–20",
      insight: null,
    });
    expect(muscle("chest", [slot("bench", { sets: 20 })])).toEqual({
      muscle: "chest",
      sets: 20,
      text: "chest: 20 Hard Sets a week, Hypertrophy target 10–20",
      insight: null,
    });
  });

  it("says how many to cut over the range", () => {
    expect(muscle("chest", [slot("bench", { sets: 24 })])?.insight).toMatchObject({
      standing: "over",
      text: "chest: 24 Hard Sets a week, Hypertrophy target 10–20: cut 4",
    });
    expect(muscle("chest", [slot("bench", { sets: 1 })])?.insight?.text).toContain("chest: 1 Hard Set a week");
  });

  it("cites the source of the range and its caveat", () => {
    const insight = muscle("chest", [slot("bench")])?.insight;
    expect(insight?.citations.map((c) => c.source)).toEqual(["Schoenfeld 2017b", "Baz-Valle 2022", "Pelland 2025"]);
    const strength = programChecks([slot("bench")], exerciseOf, activeTargets("Strength", "intermediate"));
    expect(strength.hardSets.find((m) => m.muscle === "chest")?.insight?.note).toBe("partly editorial");
  });

  it("scales the range by Training Experience", () => {
    const beginner = programChecks([slot("bench", { sets: 7 })], exerciseOf, activeTargets("Hypertrophy", "beginner"));
    expect(beginner.hardSets.find((m) => m.muscle === "chest")?.insight).toBeNull();
  });

  it("flags every major muscle left out, and any other muscle only when the Program trains it", () => {
    const names = project([slot("bench")]).hardSets.map((m) => m.muscle);
    expect(names).toEqual([
      "chest",
      "lats",
      "middle back",
      "shoulders",
      "biceps",
      "triceps",
      "quadriceps",
      "hamstrings",
      "glutes",
      "calves",
      "abdominals",
    ]);
    expect(muscle("forearms", [slot("wrist")])?.insight?.text).toBe("forearms: 3 Hard Sets a week, Hypertrophy target 10–20: add 7");
  });

  it("counts the sets of a cardio Exercise's Exercise Slot: it is performed as Hard Sets", () => {
    const hold = { ...slot("rower"), ...measured("seconds", { min: 30, max: 60 }) };
    expect(muscle("quadriceps", [slot("bench"), hold])?.sets).toBe(3);
    expect(muscle("quadriceps", [hold])?.insight?.text).toBe("quadriceps: 3 Hard Sets a week, Hypertrophy target 10–20: add 7");
  });

  it("projects nothing for a Program without Exercise Slots", () => {
    expect(project([])).toEqual({ hardSets: [], insights: [] });
  });

  it("does not call a muscle low when an Exercise Slot's Exercise is unknown: its muscles could be those", () => {
    const { hardSets } = project([slot("gone"), slot("bench", { sets: 24 })]);
    expect(hardSets.filter((m) => m.insight?.standing === "under")).toEqual([]);
    expect(hardSets.find((m) => m.muscle === "chest")?.insight?.standing).toBe("over");
  });
});

describe("rep ranges of a Program", () => {
  it("flags a range that starts below the Goal Profile's", () => {
    expect(textsOf([slot("bench", {}, [4, 8])], "reps")).toEqual([
      "Bench Press: 4–8 reps planned, Hypertrophy target 6–15: raise the bottom to 6",
    ]);
  });

  it("flags a range that ends above the Goal Profile's", () => {
    expect(textsOf([slot("bench", {}, [12, 20])], "reps")).toEqual([
      "Bench Press: 12–20 reps planned, Hypertrophy target 6–15: lower the top to 15",
    ]);
  });

  it("names the whole range to plan when the two do not overlap", () => {
    expect(textsOf([slot("bench", {}, [3, 5])], "reps")).toEqual(["Bench Press: 3–5 reps planned, Hypertrophy target 6–15: plan 6–15"]);
    expect(textsOf([slot("bench", {}, [20, 20])], "reps")).toEqual(["Bench Press: 20 reps planned, Hypertrophy target 6–15: plan 6–15"]);
  });

  it("gives no Insight within the range, or for a hold, which counts no reps", () => {
    expect(textsOf([slot("bench", {}, [6, 15])], "reps")).toEqual([]);
    expect(textsOf([{ ...slot("plank"), measure: "seconds", min: 60, max: 90 }], "reps")).toEqual([]);
  });

  it("cites its source", () => {
    const insight = project([slot("bench", {}, [3, 5])]).insights.find((i) => i.check === "reps");
    expect(insight?.citations.map((c) => c.source)).toEqual(["Schoenfeld 2017a", "Lopez 2021", "ACSM 2009"]);
  });
});

describe("rest of a Program", () => {
  it("says how much to add to a short rest and cut from a long one", () => {
    expect(textsOf([slot("bench", { restSeconds: 60 })], "rest")).toEqual(["Bench Press: rest 1:00, Hypertrophy target 2–3 min: add 1:00"]);
    expect(textsOf([slot("bench", { restSeconds: 210 })], "rest")).toEqual([
      "Bench Press: rest 3:30, Hypertrophy target 2–3 min: cut 0:30",
    ]);
  });

  it("gives no Insight within the range, at both ends of it", () => {
    expect(textsOf([slot("bench", { restSeconds: 120 }), slot("curl", { restSeconds: 180 })], "rest")).toEqual([]);
  });

  it("says nothing about the rest in a Superset, where the other Exercise is also between two sets of one", () => {
    const superset = [slot("bench", { restSeconds: 0, supersetId: "a" }), slot("curl", { restSeconds: 60, supersetId: "a" })];
    expect(textsOf(superset, "rest")).toEqual([]);
  });

  it("says nothing about the rest of a slot of fewer than two sets: no rest falls between two of them", () => {
    expect(textsOf([slot("bench", { sets: 0, restSeconds: 60 })], "rest")).toEqual([]);
    expect(textsOf([slot("bench", { sets: 1, restSeconds: 60 })], "rest")).toEqual([]);
    expect(textsOf([slot("bench", { sets: 1, restSeconds: 600 }), slot("bench", { sets: 1, restSeconds: 600 })], "rest")).toEqual([]);
    expect(textsOf([slot("bench", { sets: 2, restSeconds: 60 })], "rest")).toHaveLength(1);
    // The one-set slot's timer is not judged beside a slot of the same Exercise that does rest between sets.
    expect(textsOf([slot("bench", { sets: 3, restSeconds: 60 }), slot("bench", { sets: 1, restSeconds: 600 })], "rest")).toEqual([
      "Bench Press: rest 1:00, Hypertrophy target 2–3 min: add 1:00",
    ]);
  });

  it("cites its source, and says each thing once for two slots that say the same", () => {
    const slots = [slot("bench", { restSeconds: 60 }), slot("bench", { restSeconds: 60 })];
    const rest = project(slots).insights.filter((i) => i.check === "rest");
    expect(rest).toHaveLength(1);
    expect(rest[0]?.citations.map((c) => c.source)).toEqual(["Schoenfeld 2016", "ACSM 2009"]);
  });
});

/** Monday 2 March 2026 and the days after it, at 18:00 local. */
const day = (n: number) => new Date(2026, 2, 1 + n, 18).getTime();
const [MONDAY, TUESDAY, WEDNESDAY] = [day(1), day(2), day(3)];

type Performed = CheckedSession["exercises"][number];

/** An Exercise performed with one set of each entry: reps, or [reps, Set Type]. */
const performed = (
  exerciseId: string,
  reps: (number | [number, SetType])[],
  overrides: Partial<Omit<Performed, "setLogs">> = {},
): Performed => ({
  exerciseId,
  exerciseName: EXERCISES[exerciseId]?.name ?? null,
  loadType: EXERCISES[exerciseId]?.loadType ?? "external",
  supersetId: null,
  prescription: { restSeconds: 150 },
  setLogs: reps.map((entry) => {
    const [amount, setType] = typeof entry === "number" ? [entry, "working" as const] : entry;
    return { setType, measure: "reps" as const, amount, loadKg: kg(60), side: null };
  }),
  ...overrides,
});

const session = (startedAt: number, exercises: Performed[], cardio: [minutes: number, Intensity][] = []): CheckedSession => ({
  startedAt,
  exercises,
  cardioLogs: cardio.map(([minutes, intensity]) => ({ durationSeconds: minutes * 60, intensity })),
});

/** `count` working sets of 10 reps. */
const tens = (count: number) => Array.from({ length: count }, () => 10);

interface Data {
  sessions?: CheckedSession[];
  weighIns?: WeighInInput[];
  goal?: ActiveTargets;
}
const record = ({ sessions = [], weighIns = [], goal = targets }: Data) => ({ sessions, weighIns, exerciseOf, targets: goal });

const week = (data: Data, now = WEDNESDAY) => weekInsights(record(data), now);
const weekTexts = (data: Data, check: string, now = WEDNESDAY) =>
  week(data, now)
    .filter((i) => i.check === check)
    .map((i) => i.text);
const about = (data: Data, subject: string) => week(data).find((i) => i.text.startsWith(`${subject}:`));

describe("Hard Sets per muscle of a week", () => {
  it("adds up the week's Hard Sets, warm-ups left out, and says how many to add", () => {
    const sessions = [
      session(MONDAY, [performed("bench", [[10, "warm-up"], 10, [10, "drop"]])]),
      session(TUESDAY, [performed("bench", [[10, "failure"]])]),
    ];
    expect(about({ sessions }, "chest")).toMatchObject({
      check: "hard-sets",
      standing: "under",
      text: "chest: 3 Hard Sets this week, Hypertrophy target 10–20: add 7",
    });
  });

  it("gives no Insight within the range and says how many to cut over it", () => {
    expect(about({ sessions: [session(MONDAY, [performed("bench", tens(10))])] }, "chest")).toBeUndefined();
    expect(about({ sessions: [session(MONDAY, [performed("bench", tens(23))])] }, "chest")?.text).toBe(
      "chest: 23 Hard Sets this week, Hypertrophy target 10–20: cut 3",
    );
  });

  it("counts one side of a unilateral set half and asks for whole sets", () => {
    const oneSide = performed("curl", [10]);
    const sessions = [session(MONDAY, [{ ...oneSide, setLogs: oneSide.setLogs.map((s) => ({ ...s, side: "left" as const })) }])];
    expect(about({ sessions }, "biceps")?.text).toBe("biceps: 0.5 Hard Sets this week, Hypertrophy target 10–20: add 10");
  });

  it("says nothing about a week in which nothing was logged, whatever came before it", () => {
    const lastWeek = [session(day(-5), [performed("bench", [10])])];
    expect(week({ sessions: lastWeek })).toEqual([]);
    expect(week({ sessions: [session(MONDAY, [performed("bench", [])])] })).toEqual([]);
  });

  it("does not call a muscle low when a performed Exercise is unknown: its muscles could be those", () => {
    const sessions = [session(MONDAY, [performed("gone", [10]), performed("bench", tens(21))])];
    expect(week({ sessions }).filter((i) => i.check === "hard-sets")).toMatchObject([{ standing: "over" }]);
  });
});

describe("rep ranges of performed Sessions", () => {
  it("counts the working and failure sets outside the range, each side of it apart, and says how many reps to aim for", () => {
    const sessions = [session(MONDAY, [performed("bench", [4, [5, "failure"], 10, 18, [30, "drop"], [20, "warm-up"]])])];
    expect(weekTexts({ sessions }, "reps")).toEqual([
      "Bench Press: 2 of 4 sets below 6 reps, Hypertrophy target 6–15: aim for 6 reps or more in those sets",
      "Bench Press: 1 of 4 sets above 15 reps, Hypertrophy target 6–15: aim for 15 reps or fewer in that set",
    ]);
  });

  it("gives no Insight for sets within the range", () => {
    expect(weekTexts({ sessions: [session(MONDAY, [performed("bench", [6, 15])])] }, "reps")).toEqual([]);
  });

  /** Loads and effort that rule one load change or another out: none added, no assistance, spare reps, at failure. */
  const LOADS = [
    ["one load", [kg(60), kg(60)], null],
    ["different loads", [kg(40), kg(80)], null],
    ["no added load or assistance", [null, null], null],
    ["zero kg", [kg(0), kg(0)], null],
    ["5 reps in reserve", [kg(60), kg(60)], 5],
    ["none in reserve", [kg(60), kg(60)], 0],
  ] as const;

  it.each(
    (["external", "bodyweight", "assisted"] as const).flatMap((loadType) =>
      LOADS.map(([what, loads, rir]) => ({ loadType, what, loads, rir })),
    ),
  )("asks only for reps in the affected sets: $loadType, $what", ({ loadType, loads, rir }) => {
    const sets = performed("bench", [4, 4, 20, 20], { loadType });
    const of = session(MONDAY, [{ ...sets, setLogs: sets.setLogs.map((s, i) => ({ ...s, loadKg: loads[i % 2] ?? null, rir })) }]);
    const data = { ...record({ sessions: [of] }), exerciseOf: () => exercise({ loadType }) };
    const reps = (insights: ReturnType<typeof weekInsights>) => insights.filter((i) => i.check === "reps").map((i) => i.text);
    const expected = [
      "Bench Press: 2 of 4 sets below 6 reps, Hypertrophy target 6–15: aim for 6 reps or more in those sets",
      "Bench Press: 2 of 4 sets above 15 reps, Hypertrophy target 6–15: aim for 15 reps or fewer in those sets",
    ];
    expect(reps(weekInsights(data, WEDNESDAY))).toEqual(expected);
    expect(reps(sessionInsights(data, of, WEDNESDAY))).toEqual(expected);
  });

  it("pools an Exercise's entries, sides and loads, and still speaks only of the sets outside the range", () => {
    const sided = performed("curl", [4, 4, 10]);
    const sessions = [
      session(MONDAY, [
        { ...sided, setLogs: sided.setLogs.map((s, i) => ({ ...s, side: i === 1 ? ("right" as const) : ("left" as const) })) },
      ]),
      session(TUESDAY, [performed("curl", [10])]),
    ];
    expect(weekTexts({ sessions }, "reps")).toEqual([
      "Curl: 2 of 4 sets below 6 reps, Hypertrophy target 6–15: aim for 6 reps or more in those sets",
    ]);
  });

  it("gives no advice from sets logged before the Exercise's Load Type changed", () => {
    const sessions = [session(MONDAY, [performed("bench", [3], { loadType: "bodyweight" })])];
    expect(weekTexts({ sessions }, "reps")).toEqual([]);
    // They were still Hard Sets for the chest.
    expect(about({ sessions }, "chest")?.text).toContain("chest: 1 Hard Set this week");
  });

  it("cites its source", () => {
    const insight = week({ sessions: [session(MONDAY, [performed("bench", [3])])] }).find((i) => i.check === "reps");
    expect(insight?.citations.map((c) => c.source)).toEqual(["Schoenfeld 2017a", "Lopez 2021", "ACSM 2009"]);
  });
});

describe("rest of performed Sessions", () => {
  const rested = (restSeconds: number, overrides: Partial<Performed> = {}) => [
    session(MONDAY, [performed("bench", [10, 10], { prescription: { restSeconds }, ...overrides })]),
  ];

  it("holds the rest the Rest Timer was set to against the range", () => {
    expect(weekTexts({ sessions: rested(60) }, "rest")).toEqual(["Bench Press: rest 1:00, Hypertrophy target 2–3 min: add 1:00"]);
    expect(weekTexts({ sessions: rested(200) }, "rest")).toEqual(["Bench Press: rest 3:20, Hypertrophy target 2–3 min: cut 0:20"]);
    expect(weekTexts({ sessions: rested(120) }, "rest")).toEqual([]);
  });

  it("takes the rest of the week's last Session of the Exercise", () => {
    const sessions = [...rested(60), session(TUESDAY, [performed("bench", [10, 10])])];
    expect(weekTexts({ sessions }, "rest")).toEqual([]);
  });

  const SHORT = ["Bench Press: rest 1:00, Hypertrophy target 2–3 min: add 1:00"];
  /** Bench Press with these Set Logs, prescribed 60 s of rest. */
  const logged = (sets: [SetType, Side | null][]): Performed => {
    const short = performed(
      "bench",
      sets.map(([setType]) => [10, setType]),
      { prescription: { restSeconds: 60 } },
    );
    return { ...short, setLogs: short.setLogs.map((s, i) => ({ ...s, side: sets[i]?.[1] ?? null })) };
  };

  it.each<[string, [SetType, Side | null][], string[]]>([
    ["no set", [], []],
    ["one set", [["working", null]], []],
    ["one set to failure", [["failure", null]], []],
    [
      "two sets",
      [
        ["working", null],
        ["working", null],
      ],
      SHORT,
    ],
    [
      "a working set and one to failure",
      [
        ["working", null],
        ["failure", null],
      ],
      SHORT,
    ],
    [
      "a warm-up and one set",
      [
        ["warm-up", null],
        ["working", null],
      ],
      [],
    ],
    [
      "two warm-ups",
      [
        ["warm-up", null],
        ["warm-up", null],
      ],
      [],
    ],
    [
      "a set and its drop sets, done without rest",
      [
        ["working", null],
        ["drop", null],
        ["drop", null],
      ],
      [],
    ],
    [
      "one set on each side",
      [
        ["working", "left"],
        ["working", "right"],
      ],
      [],
    ],
    [
      "two sets on one side",
      [
        ["working", "left"],
        ["working", "right"],
        ["working", "left"],
      ],
      SHORT,
    ],
  ])("judges rest only where one fell between two sets: %s", (_, sets, expected) => {
    const of = session(MONDAY, [logged(sets)]);
    expect(weekTexts({ sessions: [of] }, "rest")).toEqual(expected);
    const inSession = sessionInsights(record({ sessions: [of] }), of, WEDNESDAY).filter((i) => i.check === "rest");
    expect(inSession.map((i) => i.text)).toEqual(expected);
  });

  it("keeps the rest of an earlier Session with two sets when a later one, or a later entry, has one", () => {
    const single = performed("bench", [10]);
    expect(weekTexts({ sessions: [...rested(60), session(TUESDAY, [single])] }, "rest")).toEqual(SHORT);
    const both = session(MONDAY, [
      logged([
        ["working", null],
        ["working", null],
      ]),
      single,
    ]);
    expect(weekTexts({ sessions: [both] }, "rest")).toEqual(SHORT);
    // Two entries of one set each are two occurrences without a rest between sets.
    const apart = session(MONDAY, [logged([["working", null]]), logged([["working", null]])]);
    expect(weekTexts({ sessions: [apart] }, "rest")).toEqual([]);
  });

  it("says nothing without a Set Prescription, in a Superset, or for an Exercise with no Hard Set", () => {
    expect(weekTexts({ sessions: rested(60, { prescription: null }) }, "rest")).toEqual([]);
    expect(weekTexts({ sessions: rested(60, { supersetId: "a" }) }, "rest")).toEqual([]);
    expect(weekTexts({ sessions: [session(MONDAY, [performed("bench", [], { prescription: { restSeconds: 60 } })])] }, "rest")).toEqual([]);
  });
});

describe("cardio minutes of a week", () => {
  const trained = (cardio: [number, Intensity][]) => [session(MONDAY, [performed("bench", [10])], cardio)];

  it("counts moderate-equivalent minutes and says how many to add", () => {
    // 20 moderate, 10 vigorous counted twice, 30 easy not at all.
    const sessions = trained([
      [20, "moderate"],
      [10, "vigorous"],
      [30, "easy"],
    ]);
    expect(about({ sessions }, "Cardio")).toMatchObject({
      check: "cardio",
      standing: "under",
      text: "Cardio: 40 moderate min this week, Hypertrophy target 60–150: add 20",
    });
  });

  it("gives no Insight within the range and says how far over it is, for information", () => {
    expect(about({ sessions: trained([[60, "moderate"]]) }, "Cardio")).toBeUndefined();
    expect(about({ sessions: trained([[90, "vigorous"]]) }, "Cardio")?.text).toBe(
      "Cardio: 180 moderate min this week, Hypertrophy target 60–150: 30 over, for information",
    );
  });

  it("counts no cardio logged in a week of training as none, and says nothing about an empty week", () => {
    expect(about({ sessions: trained([]) }, "Cardio")?.text).toBe("Cardio: 0 moderate min this week, Hypertrophy target 60–150: add 60");
    expect(week({})).toEqual([]);
  });

  it("cites its source and the caveat on it", () => {
    const insight = about({ sessions: trained([]) }, "Cardio");
    expect(insight?.citations.map((c) => c.source)).toEqual(["Schumann 2022", "Wilson 2012"]);
    expect(insight?.note).toBe("editorial");
  });
});

describe("Trend Weight rate", () => {
  /** A Weigh-in a week before Monday and one on Monday, so the Trend Weight changes by their difference in a week. */
  const weighed = (before: number, after: number): WeighInInput[] => [
    { weightKg: kg(before), recordedAt: day(-6) },
    { weightKg: kg(after), recordedAt: MONDAY },
  ];
  const trend = (before: number, after: number, goal = targets) => about({ weighIns: weighed(before, after), goal }, "Trend Weight");

  it("says how much more to gain under the range, and less over it", () => {
    expect(trend(100, 100.1)).toMatchObject({
      check: "trend-weight",
      standing: "under",
      text: "Trend Weight: gaining 0.1% a week, Hypertrophy target gaining 0.25–0.5%: gain 0.15% more a week",
    });
    expect(trend(99, 100)).toMatchObject({
      standing: "over",
      text: "Trend Weight: gaining 1% a week, Hypertrophy target gaining 0.25–0.5%: gain 0.5% less a week",
    });
  });

  it("gives no Insight within the range", () => {
    expect(trend(99.7, 100)).toBeUndefined();
  });

  it("words a loss target in losses", () => {
    const fatLoss = activeTargets("Fat Loss", "intermediate");
    expect(trend(101, 100, fatLoss)?.text).toBe("Trend Weight: losing 1% a week, Fat Loss target losing 0.5–0.75%: lose 0.25% less a week");
    expect(trend(100, 100, fatLoss)?.text).toBe(
      "Trend Weight: steady at 0% a week, Fat Loss target losing 0.5–0.75%: lose 0.5% more a week",
    );
  });

  it("words a holding target as a band, whose ends are already outside", () => {
    const fitness = activeTargets("General Fitness", "intermediate");
    expect(trend(101, 100, fitness)?.text).toBe(
      "Trend Weight: losing 1% a week, General Fitness target above -0.25% and below +0.25%: lose less than 0.25% a week",
    );
    expect(trend(99.75, 100, fitness)?.text).toBe(
      "Trend Weight: gaining 0.25% a week, General Fitness target above -0.25% and below +0.25%: gain less than 0.25% a week",
    );
  });

  /** A rate of `percent` % a week: the latest Weigh-in is 100 kg. */
  const atRate = (percent: number, goal = targets) => trend(100 - percent, 100, goal)?.text ?? null;

  /** A probe's rate, and what follows "Trend Weight: " and, after it, the target and the action; null within the range. */
  type Probe = [rate: number, expected: [found: string, wanted: string, action: string] | null];
  const gain = (min: number, max: number): Probe[] => [
    [
      min - 0.001,
      min === 0
        ? ["losing 0.001%", "gaining 0–" + max + "%", "gain 0.001% more"]
        : ["gaining 0.249%", "gaining 0.25–0.5%", "gain 0.001% more"],
    ],
    [max + 0.001, [`gaining ${max + 0.001}%`, `gaining ${min}–${max}%`, "gain 0.001% less"]],
    [min, null],
    [max, null],
  ];
  const BAND = "above -0.25% and below +0.25%";
  const HOLD: Probe[] = [
    [-0.251, ["losing 0.251%", BAND, "lose less than 0.25%"]],
    [0.251, ["gaining 0.251%", BAND, "gain less than 0.25%"]],
    [-0.25, ["losing 0.25%", BAND, "lose less than 0.25%"]],
    [0.25, ["gaining 0.25%", BAND, "gain less than 0.25%"]],
  ];
  const FAT_LOSS: Probe[] = [
    [-0.751, ["losing 0.751%", "losing 0.5–0.75%", "lose 0.001% less"]],
    [-0.499, ["losing 0.499%", "losing 0.5–0.75%", "lose 0.001% more"]],
    [-0.75, null],
    [-0.5, null],
  ];
  const MATRIX: Record<GoalProfile, Record<TrainingExperience, Probe[]>> = {
    Strength: { beginner: gain(0, 0.5), intermediate: gain(0, 0.25), advanced: gain(0, 0.25) },
    Hypertrophy: { beginner: gain(0.25, 0.5), intermediate: gain(0.25, 0.5), advanced: gain(0, 0.25) },
    "Muscular Endurance": { beginner: HOLD, intermediate: HOLD, advanced: HOLD },
    "Fat Loss": { beginner: FAT_LOSS, intermediate: FAT_LOSS, advanced: FAT_LOSS },
    "General Fitness": { beginner: HOLD, intermediate: HOLD, advanced: HOLD },
  };

  it.each(GOAL_PROFILES.flatMap((goal) => TRAINING_EXPERIENCES.map((experience) => ({ goal, experience }))))(
    "shows a rate beside an end, and on it, as what it is: $goal, $experience",
    ({ goal, experience }) => {
      const probes = MATRIX[goal][experience];
      const expected = probes.map(([rate, parts]) => [
        rate,
        parts && `Trend Weight: ${parts[0]} a week, ${goal} target ${parts[1]}: ${parts[2]} a week`,
      ]);
      expect(probes.map(([rate]) => [rate, atRate(rate, activeTargets(goal, experience))])).toEqual(expected);
    },
  );

  it("keeps as many decimals as the rate needs, and no more", () => {
    const fitness = activeTargets("General Fitness", "intermediate");
    expect(atRate(0.50001)).toContain("gaining 0.50001% a week");
    expect(atRate(0.50001)).toContain("gain 0.00001% less a week");
    expect(atRate(0.249999)).toContain("gain 0.000001% more a week");
    expect(atRate(1.234567)).toContain("gaining 1.23% a week");
    expect(atRate(1.234567)).toContain("gain 0.73% less a week");
    expect(atRate(-3, fitness)).toContain("lose less than 0.25% a week");
    expect(atRate(0.249999, fitness)).toBeNull();
  });

  it("is as precise at a body weight that is no round number", () => {
    const at = (percent: number, latest: number) => trend(latest - (latest * percent) / 100, latest)?.text;
    expect(at(0.501, 73.3)).toBe("Trend Weight: gaining 0.501% a week, Hypertrophy target gaining 0.25–0.5%: gain 0.001% less a week");
    expect(at(0.249, 61.7)).toBe("Trend Weight: gaining 0.249% a week, Hypertrophy target gaining 0.25–0.5%: gain 0.001% more a week");
    expect(at(0.5, 82.4)).toBeUndefined();
    expect(at(0.25, 118.9)).toBeUndefined();
  });

  it("is as precise in a Session Report", () => {
    const of = session(MONDAY, []);
    const insights = sessionInsights(record({ sessions: [of], weighIns: weighed(99.499, 100) }), of, WEDNESDAY);
    expect(insights.map((i) => i.text)).toEqual([
      "Trend Weight: gaining 0.501% a week, Hypertrophy target gaining 0.25–0.5%: gain 0.001% less a week",
    ]);
  });

  it("is judged without any Session that week", () => {
    expect(week({ weighIns: weighed(99, 100) }).map((i) => i.check)).toEqual(["trend-weight"]);
  });

  it("says nothing with less than a week of Weigh-ins, or none in the last week", () => {
    expect(trend(100, 100)).toBeDefined();
    expect(about({ weighIns: [{ weightKg: kg(100), recordedAt: MONDAY }] }, "Trend Weight")).toBeUndefined();
    expect(week({ weighIns: weighed(99, 100) }, day(20))).toEqual([]);
  });

  it("cites its source", () => {
    expect(trend(99, 100)?.citations.map((c) => c.source)).toEqual(["Iraki 2019", "Helms 2023"]);
  });
});

describe("Insights of one Session", () => {
  const data = (sessions: CheckedSession[], weighIns: WeighInInput[] = []) => record({ sessions, weighIns });
  const textsFor = (sessions: CheckedSession[], of: CheckedSession, now = WEDNESDAY) =>
    sessionInsights(data(sessions), of, now).map((i) => i.text);

  it("counts its whole week, for the muscles it trained", () => {
    const monday = session(MONDAY, [performed("bench", tens(3)), performed("curl", [10])]);
    const tuesday = session(TUESDAY, [performed("bench", tens(2))]);
    const later = session(WEDNESDAY, [performed("bench", tens(4))]);
    const texts = textsFor([later, tuesday, monday], tuesday);
    expect(texts).toContain("chest: 9 Hard Sets this week, Hypertrophy target 10–20: add 1");
    expect(texts.filter((t) => t.startsWith("biceps"))).toEqual([]);
    expect(texts.filter((t) => t.startsWith("hamstrings"))).toEqual([]);
  });

  it("judges reps and rest by its own sets only", () => {
    const monday = session(MONDAY, [performed("curl", [3, 3], { prescription: { restSeconds: 30 } })]);
    const tuesday = session(TUESDAY, [performed("bench", [20, 20], { prescription: { restSeconds: 60 } })]);
    const checked = sessionInsights(data([monday, tuesday]), tuesday, WEDNESDAY).filter((i) => i.check === "reps" || i.check === "rest");
    expect(checked.map((i) => i.text.split(":")[0])).toEqual(["Bench Press", "Bench Press"]);
  });

  it("says that week of a Session from an earlier one, and reads no Weigh-in after its day", () => {
    const monday = session(MONDAY, [performed("bench", [10])]);
    const weighIns = [
      { weightKg: kg(99), recordedAt: day(-6) },
      { weightKg: kg(100), recordedAt: MONDAY },
      { weightKg: kg(98), recordedAt: day(10) },
    ];
    const texts = sessionInsights(data([monday], weighIns), monday, day(12)).map((i) => i.text);
    expect(texts).toContain("chest: 1 Hard Set that week, Hypertrophy target 10–20: add 9");
    expect(texts).toContain("Cardio: 0 moderate min that week, Hypertrophy target 60–150: add 60");
    expect(texts).toContain("Trend Weight: gaining 1% a week, Hypertrophy target gaining 0.25–0.5%: gain 0.5% less a week");
  });

  /** A week's totals, as the Report of its first Session gives them when revisited. */
  const totals = (first: CheckedSession, others: CheckedSession[], now: number) =>
    sessionInsights(data([first, ...others]), first, now)
      .filter((i) => i.check === "hard-sets" || i.check === "cardio")
      .map((i) => i.text);

  it.each([
    ["this week", day(5)],
    ["that week", day(12)],
  ])("counts what was done later in the week of a revisited Session: %s", (when, now) => {
    const first = session(MONDAY, [performed("bench", [10])]);
    const friday = (sets: number, minutes: number) => [session(day(5), [performed("bench", tens(sets))], [[minutes, "moderate"]])];
    expect(totals(first, [], now)).toEqual([
      `chest: 1 Hard Set ${when}, Hypertrophy target 10–20: add 9`,
      `Cardio: 0 moderate min ${when}, Hypertrophy target 60–150: add 60`,
    ]);
    // Later activity brings both to target, keeps both short, or takes both over.
    expect(totals(first, friday(9, 60), now)).toEqual([]);
    expect(totals(first, friday(4, 20), now)).toEqual([
      `chest: 5 Hard Sets ${when}, Hypertrophy target 10–20: add 5`,
      `Cardio: 20 moderate min ${when}, Hypertrophy target 60–150: add 40`,
    ]);
    expect(totals(first, friday(22, 160), now)).toEqual([
      `chest: 23 Hard Sets ${when}, Hypertrophy target 10–20: cut 3`,
      `Cardio: 160 moderate min ${when}, Hypertrophy target 60–150: 10 over, for information`,
    ]);
  });

  it("counts a week from Monday's first minute to Sunday's last, and nothing outside it", () => {
    const first = session(WEDNESDAY, [performed("bench", [10])]);
    const at = (dayOfMarch: number, hours: number, minutes: number) =>
      session(new Date(2026, 2, dayOfMarch, hours, minutes).getTime(), [performed("bench", [10])]);
    // 2 March 2026 is a Monday.
    const others = [at(1, 23, 59), at(2, 0, 0), at(8, 23, 59), at(9, 0, 0)];
    expect(totals(first, others, day(12))[0]).toBe("chest: 3 Hard Sets that week, Hypertrophy target 10–20: add 7");
  });

  it("reports only the muscles the revisited Session trained, with a later unknown Exercise hiding what may be low", () => {
    const first = session(MONDAY, [performed("bench", [10])]);
    expect(totals(first, [session(TUESDAY, [performed("curl", [10])])], WEDNESDAY).filter((t) => t.startsWith("biceps"))).toEqual([]);
    expect(totals(first, [session(TUESDAY, [performed("gone", [10])])], WEDNESDAY).filter((t) => t.startsWith("chest"))).toEqual([]);
  });

  it("groups the Insights by check, Hard Sets first", () => {
    const monday = session(MONDAY, [performed("bench", [3, 3], { prescription: { restSeconds: 30 } })]);
    const checks = sessionInsights(
      data(
        [monday],
        [
          { weightKg: kg(99), recordedAt: day(-6) },
          { weightKg: kg(100), recordedAt: MONDAY },
        ],
      ),
      monday,
      WEDNESDAY,
    ).map((i) => i.check);
    expect(checks).toEqual(["hard-sets", "reps", "rest", "cardio", "trend-weight"]);
  });
});

describe("cardio Exercises of the bundled catalog, run as sets", () => {
  const catalog = bundledExercises.map((e) => ({ ...e, ...(enrichments as Record<string, ExerciseEnrichment>)[e.id] }));
  const cardio = catalog.filter((e) => e.movementPattern === "cardio");
  const find = (id: string) => catalog.find((e) => e.id === id) ?? null;

  /** `sets` sets of the Exercise, planned and then performed, both with 60 s of rest. */
  const both = (entry: (typeof catalog)[number], sets: number) => {
    const measure = measureFor(entry.loadType);
    const planned = programChecks(
      [{ exerciseId: entry.id, supersetId: null, sets, restSeconds: 60, ...measured(measure, { min: 8, max: 12 }) }],
      find,
      targets,
    );
    const of = session(MONDAY, [
      {
        exerciseId: entry.id,
        exerciseName: entry.name,
        loadType: entry.loadType,
        supersetId: null,
        prescription: { restSeconds: 60 },
        setLogs: Array.from({ length: sets }, () => ({
          setType: "working" as const,
          ...measured(measure, { amount: 10 }),
          loadKg: null,
          side: null,
        })),
      },
    ]);
    const data = { ...record({ sessions: [of] }), exerciseOf: find };
    return { planned, weekly: weekInsights(data, WEDNESDAY), report: sessionInsights(data, of, WEDNESDAY) };
  };
  const texts = (insights: readonly { check: string; text: string }[], check: string) =>
    insights.filter((i) => i.check === check).map((i) => i.text);

  it("finds them in the catalog", () => {
    expect(cardio).toHaveLength(14);
  });

  it("projects every Exercise of the catalog as it is then counted", () => {
    const differing = catalog.filter((entry) => {
      const { planned, weekly, report } = both(entry, 3);
      const projected = planned.hardSets.flatMap((m) => (m.insight ? [m.insight.text.replace(" a week,", " this week,")] : []));
      const hardSets = texts(weekly, "hard-sets");
      return (
        JSON.stringify(projected) !== JSON.stringify(hardSets) ||
        !texts(report, "hard-sets").every((t) => projected.includes(t)) ||
        texts(report, "hard-sets").length === 0 ||
        JSON.stringify(texts(planned.insights, "rest")) !== JSON.stringify(texts(weekly, "rest"))
      );
    });
    expect(differing.map((e) => e.id)).toEqual([]);
  });

  it.each([
    ["Rope_Jumping", "seconds", "quadriceps"],
    ["Skating", "seconds", "quadriceps"],
    ["Step_Mill", "seconds", "quadriceps"],
    ["Running_Treadmill", "km", "quadriceps"],
    ["Rowing_Stationary", "km", "quadriceps"],
    ["Prowler_Sprint", "km", "hamstrings"],
  ])("counts 3 sets of %s, in %s, for the %s", (id, measure, muscleName) => {
    const entry = find(id)!;
    expect(measureFor(entry.loadType)).toBe(measure);
    const { planned, weekly } = both(entry, 3);
    expect(planned.hardSets.find((m) => m.muscle === muscleName)?.text).toBe(
      `${muscleName}: 3 Hard Sets a week, Hypertrophy target 10–20: add 7`,
    );
    expect(texts(weekly, "hard-sets")).toContain(`${muscleName}: 3 Hard Sets this week, Hypertrophy target 10–20: add 7`);
    // Sets are not Cardio Logs: they give no cardio minutes.
    expect(texts(weekly, "cardio")).toEqual(["Cardio: 0 moderate min this week, Hypertrophy target 60–150: add 60"]);
  });

  it("gives a Cardio Log its minutes and no Hard Set", () => {
    const of = session(MONDAY, [], [[30, "moderate"]]);
    const insights = weekInsights({ ...record({ sessions: [of] }), exerciseOf: find }, WEDNESDAY);
    expect(texts(insights, "cardio")).toEqual(["Cardio: 30 moderate min this week, Hypertrophy target 60–150: add 30"]);
    expect(insights.find((i) => i.text.startsWith("quadriceps:"))?.text).toContain("0 Hard Sets");
  });

  it("counts them in a mixed Program and in a Superset", () => {
    const run = { ...slot("Running_Treadmill", { sets: 4, supersetId: "a", restSeconds: 0 }), ...measured("km", { min: 1, max: 2 }) };
    const { hardSets, insights } = programChecks([slot("Barbell_Squat", { supersetId: "a", restSeconds: 0 }), run], find, targets);
    expect(hardSets.find((m) => m.muscle === "quadriceps")?.sets).toBe(7);
    expect(insights).toEqual([]);
  });
});

describe("the measure of a checked Exercise Slot", () => {
  it("takes its km range as Km only", () => {
    // @ts-expect-error a plain number is no Km
    const plain: CheckedSlot = { exerciseId: "rower", supersetId: null, sets: 1, restSeconds: 0, measure: "km", min: 1, max: 2 };
    const distance: CheckedSlot = { exerciseId: "rower", supersetId: null, sets: 1, restSeconds: 0, ...measured("km", { min: 1, max: 2 }) };
    expect(plain.min).toBe(distance.min);
  });

  it("holds each end to it, also when the measure is only known to be one of the three", () => {
    const rest = { exerciseId: "rower", supersetId: null, sets: 1, restSeconds: 0 };
    const measure = "km" as Measure;
    // @ts-expect-error one end being a Km does not make the other one
    const half: CheckedSlot = { ...rest, measure: "km", min: km(1), max: 2 };
    // @ts-expect-error the measure may be km, so a plain number is not enough
    const unknown: CheckedSlot = { ...rest, measure, min: 1, max: 2 };
    const held: CheckedSlot = { ...rest, measure: "seconds", min: 30, max: 60 };
    expect([half.max, unknown.max, held.max]).toEqual([2, 2, 60]);
  });
});
