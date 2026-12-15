import { describe, expect, it } from "vitest";
import {
  programChecks,
  sessionInsights,
  weekInsights,
  type CheckedExercise,
  type CheckedSession,
  type CheckedSlot,
} from "./best-practice-checks";
import type { Intensity } from "./cardio-log";
import { activeTargets, type ActiveTargets } from "./goal-profile-targets";
import type { LoadType } from "./exercise-enrichment";
import type { SetType } from "./set-log";
import type { WeighInInput } from "./trend-weight";
import { kg } from "./units";

/**
 * Hypertrophy, intermediate (the approved tables): reps 6–15, 10–20 Hard Sets per muscle per week, rest 2–3 min, cardio
 * 60–150 moderate minutes, Trend Weight +0.25 to +0.5 % a week.
 */
const targets = activeTargets("Hypertrophy", "intermediate");

const exercise = (overrides: Partial<CheckedExercise> = {}): CheckedExercise => ({
  name: "Bench Press",
  primaryMuscles: ["chest"],
  secondaryMuscles: ["triceps"],
  movementPattern: "horizontal push",
  loadType: "external",
  ...overrides,
});

const EXERCISES: Record<string, CheckedExercise> = {
  bench: exercise(),
  curl: exercise({ name: "Curl", primaryMuscles: ["biceps"], secondaryMuscles: [], movementPattern: "isolation" }),
  wrist: exercise({ name: "Wrist Curl", primaryMuscles: ["forearms"], secondaryMuscles: [], movementPattern: "isolation" }),
  rower: exercise({ name: "Rowing", primaryMuscles: ["quadriceps"], movementPattern: "cardio", loadType: "time" }),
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

  it("counts no Hard Sets for a cardio Exercise", () => {
    expect(muscle("quadriceps", [slot("bench"), slot("rower")])?.sets).toBe(0);
  });

  it("projects nothing for a Program without Exercise Slots, or with only cardio ones", () => {
    expect(project([])).toEqual({ hardSets: [], insights: [] });
    expect(project([slot("rower")])).toEqual({ hardSets: [], insights: [] });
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
  it("counts the working and failure sets outside the range, each side of it apart, and says what to do with the load", () => {
    const sessions = [session(MONDAY, [performed("bench", [4, [5, "failure"], 10, 18, [30, "drop"], [20, "warm-up"]])])];
    expect(weekTexts({ sessions }, "reps")).toEqual([
      "Bench Press: 2 of 4 sets below 6 reps, Hypertrophy target 6–15: use a lighter load",
      "Bench Press: 1 of 4 sets above 15 reps, Hypertrophy target 6–15: use a heavier load",
    ]);
  });

  it("gives no Insight for sets within the range", () => {
    expect(weekTexts({ sessions: [session(MONDAY, [performed("bench", [6, 15])])] }, "reps")).toEqual([]);
  });

  it("says what an easier or harder set is by Load Type", () => {
    const advice = (loadType: LoadType) =>
      weekInsights(
        {
          ...record({ sessions: [session(MONDAY, [performed("bench", [3, 20], { loadType })])] }),
          exerciseOf: () => exercise({ loadType }),
        },
        WEDNESDAY,
      )
        .filter((i) => i.check === "reps")
        .map((i) => i.text.split(": ").at(-1));
    expect(advice("bodyweight")).toEqual(["make the sets easier", "add load"]);
    expect(advice("assisted")).toEqual(["add assistance", "use less assistance"]);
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
    session(MONDAY, [performed("bench", [10], { prescription: { restSeconds }, ...overrides })]),
  ];

  it("holds the rest the Rest Timer was set to against the range", () => {
    expect(weekTexts({ sessions: rested(60) }, "rest")).toEqual(["Bench Press: rest 1:00, Hypertrophy target 2–3 min: add 1:00"]);
    expect(weekTexts({ sessions: rested(200) }, "rest")).toEqual(["Bench Press: rest 3:20, Hypertrophy target 2–3 min: cut 0:20"]);
    expect(weekTexts({ sessions: rested(120) }, "rest")).toEqual([]);
  });

  it("takes the rest of the week's last Session of the Exercise", () => {
    const sessions = [...rested(60), session(TUESDAY, [performed("bench", [10])])];
    expect(weekTexts({ sessions }, "rest")).toEqual([]);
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
      "Trend Weight: losing 1% a week, General Fitness target between -0.25% and +0.25%: lose 0.75% less a week",
    );
    expect(trend(99.75, 100, fitness)?.text).toBe(
      "Trend Weight: gaining 0.25% a week, General Fitness target between -0.25% and +0.25%: bring it inside the band",
    );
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

  it("counts the week up to and including it, for the muscles it trained", () => {
    const monday = session(MONDAY, [performed("bench", tens(3)), performed("curl", [10])]);
    const tuesday = session(TUESDAY, [performed("bench", tens(2))]);
    const later = session(WEDNESDAY, [performed("bench", tens(4))]);
    const texts = textsFor([later, tuesday, monday], tuesday);
    expect(texts).toContain("chest: 5 Hard Sets this week, Hypertrophy target 10–20: add 5");
    expect(texts.filter((t) => t.startsWith("biceps"))).toEqual([]);
    expect(texts.filter((t) => t.startsWith("hamstrings"))).toEqual([]);
  });

  it("judges reps and rest by its own sets only", () => {
    const monday = session(MONDAY, [performed("curl", [3], { prescription: { restSeconds: 30 } })]);
    const tuesday = session(TUESDAY, [performed("bench", [20], { prescription: { restSeconds: 60 } })]);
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

  it("groups the Insights by check, Hard Sets first", () => {
    const monday = session(MONDAY, [performed("bench", [3], { prescription: { restSeconds: 30 } })]);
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
