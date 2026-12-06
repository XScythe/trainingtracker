import { describe, expect, it } from "vitest";
import type { LoadType } from "./exercise-enrichment";
import { measureFor } from "./set-prescription";
import {
  hardSetCount,
  isHardSet,
  sessionReport,
  setVolumeKg,
  volumeKg,
  type ReportExercise,
  type ReportSession,
  type ReportSetLog,
} from "./session-report";

const set = (overrides: Partial<ReportSetLog> = {}): ReportSetLog => ({
  setType: "working",
  measure: "reps",
  amount: 8,
  loadKg: 60,
  ...overrides,
});

const exercise = (exerciseId: string, setLogs: ReportSetLog[], overrides: Partial<ReportExercise> = {}): ReportExercise => ({
  exerciseId,
  exerciseName: exerciseId,
  loadType: "external",
  setLogs,
  ...overrides,
});

const MINUTE = 60_000;
const session = (exercises: ReportExercise[], overrides: Partial<ReportSession> = {}): ReportSession => ({
  workoutTemplateId: "upper",
  startedAt: 1_000_000,
  endedAt: 1_000_000 + 52 * MINUTE,
  exercises,
  ...overrides,
});

describe("Hard Sets", () => {
  it("are the working, drop and failure sets, never a warm-up", () => {
    expect(isHardSet("warm-up")).toBe(false);
    for (const setType of ["working", "drop", "failure"] as const) expect(isHardSet(setType)).toBe(true);
  });

  it("are counted over Set Logs, with warm-ups excluded", () => {
    const logs = [set({ setType: "warm-up" }), set(), set({ setType: "drop" }), set({ setType: "failure" }), set({ setType: "warm-up" })];
    expect(hardSetCount(logs)).toBe(3);
    expect(hardSetCount([])).toBe(0);
    expect(hardSetCount([set({ setType: "warm-up" })])).toBe(0);
  });
});

describe("volume", () => {
  it("is load × reps of an external-weight set, in kg", () => {
    expect(setVolumeKg(set({ loadKg: 62.5, amount: 8 }), "external", null)).toBe(500);
    expect(setVolumeKg(set({ loadKg: 0, amount: 12 }), "external", null)).toBe(0);
  });

  it("sums every Set Log of an Exercise logged per side, so both sides count", () => {
    const sides = [
      set({ loadKg: 20, amount: 10 }),
      set({ loadKg: 20, amount: 10 }),
      set({ loadKg: 22.5, amount: 8 }),
      set({ loadKg: 22.5, amount: 8 }),
    ];
    expect(volumeKg(sides, "external", null)).toBe(200 + 200 + 180 + 180);
  });

  it("counts Hard Sets only: a warm-up adds nothing", () => {
    expect(volumeKg([set({ setType: "warm-up", loadKg: 40, amount: 10 }), set({ loadKg: 60, amount: 8 })], "external", null)).toBe(480);
    expect(volumeKg([set({ setType: "drop", loadKg: 40, amount: 10 })], "external", null)).toBe(400);
  });

  it("of a bodyweight Exercise moves the body weight plus any added load when the body weight is known", () => {
    expect(setVolumeKg(set({ loadKg: 10, amount: 5 }), "bodyweight", 80)).toBe(450);
    expect(setVolumeKg(set({ loadKg: null, amount: 10 }), "bodyweight", 80)).toBe(800);
  });

  it("of a bodyweight Exercise counts only the added load when the body weight is unknown", () => {
    expect(setVolumeKg(set({ loadKg: 10, amount: 5 }), "bodyweight", null)).toBe(50);
    expect(setVolumeKg(set({ loadKg: null, amount: 10 }), "bodyweight", null)).toBe(0);
  });

  it("of an assisted Exercise moves the body weight less the assistance, and counts nothing when the body weight is unknown", () => {
    expect(setVolumeKg(set({ loadKg: 30, amount: 10 }), "assisted", 80)).toBe(500);
    expect(setVolumeKg(set({ loadKg: null, amount: 10 }), "assisted", 80)).toBe(800);
    expect(setVolumeKg(set({ loadKg: 100, amount: 10 }), "assisted", 80)).toBe(0);
    expect(setVolumeKg(set({ loadKg: 30, amount: 10 }), "assisted", null)).toBe(0);
  });

  it("of a hold or a distance is not a load × reps, so it counts nothing", () => {
    expect(setVolumeKg(set({ measure: "seconds", amount: 45, loadKg: 10 }), "time", 80)).toBe(0);
    expect(setVolumeKg(set({ measure: "km", amount: 5, loadKg: null }), "distance", 80)).toBe(0);
  });
});

describe("Session Report", () => {
  const bench = (...logs: ReportSetLog[]) => exercise("bench", logs);
  const row = exercise("row", [set({ loadKg: 50, amount: 10 }), set({ loadKg: 50, amount: 10 })]);

  it("gives the duration, Hard Sets and volume per Exercise and in total", () => {
    const report = sessionReport(
      session([
        bench(set({ setType: "warm-up", loadKg: 40, amount: 10 }), set({ loadKg: 60, amount: 8 }), set({ loadKg: 60, amount: 7 })),
        row,
      ]),
      null,
      null,
    );
    expect(report).toMatchObject({
      durationMs: 52 * MINUTE,
      hardSets: 4,
      volumeKg: 60 * 8 + 60 * 7 + 1000,
      exercises: [
        { exerciseId: "bench", hardSets: 2, volumeKg: 900 },
        { exerciseId: "row", hardSets: 2, volumeKg: 1000 },
      ],
    });
  });

  it("has no duration for a Session that has not ended", () => {
    expect(sessionReport(session([bench(set())], { endedAt: null }), null, null).durationMs).toBeNull();
  });

  it("has no comparison for a first Session", () => {
    const report = sessionReport(session([bench(set())]), null, null);
    expect(report.comparesWithPrevious).toBe(false);
    expect(report.exercises[0].comparison).toBeNull();
  });

  it("compares each Exercise's top Hard Set load and total Hard Set reps with the previous Session, better or worse", () => {
    const previous = session([
      bench(set({ loadKg: 60, amount: 8 }), set({ loadKg: 60, amount: 8 })),
      exercise("row", [set({ loadKg: 55, amount: 10 })]),
    ]);
    const current = session([
      bench(set({ loadKg: 62.5, amount: 6 }), set({ loadKg: 62.5, amount: 6 })), // heavier, fewer reps in total (12 against 16)
      exercise("row", [set({ loadKg: 55, amount: 12 })]), // same load, more reps
    ]);
    const report = sessionReport(current, previous, null);
    expect(report.comparesWithPrevious).toBe(true);
    expect(report.exercises[0].comparison).toEqual({
      load: { kg: 62.5, previousKg: 60, verdict: "better" },
      amount: { total: 12, previous: 16, verdict: "worse" },
    });
    expect(report.exercises[1].comparison).toMatchObject({ load: { verdict: "same" }, amount: { verdict: "better" } });
  });

  it("ignores warm-ups when comparing", () => {
    const previous = session([bench(set({ loadKg: 60, amount: 8 }))]);
    const current = session([bench(set({ setType: "warm-up", loadKg: 100, amount: 20 }), set({ loadKg: 60, amount: 8 }))]);
    expect(sessionReport(current, previous, null).exercises[0].comparison).toMatchObject({
      load: { verdict: "same" },
      amount: { verdict: "same" },
    });
  });

  it("calls less assistance a better load", () => {
    const assisted = (kg: number) => exercise("pullup", [set({ loadKg: kg, amount: 8 })], { loadType: "assisted" });
    expect(sessionReport(session([assisted(20)]), session([assisted(30)]), null).exercises[0].comparison).toMatchObject({
      load: { verdict: "better" },
    });
    expect(sessionReport(session([assisted(40)]), session([assisted(30)]), null).exercises[0].comparison).toMatchObject({
      load: { verdict: "worse" },
    });
  });

  it("has no comparison for an Exercise the previous Session lacks or did not do a Hard Set of", () => {
    const previous = session([exercise("bench", [set({ setType: "warm-up" })])]);
    const report = sessionReport(session([bench(set()), exercise("curl", [set()])]), previous, null);
    expect(report.exercises.map((e) => e.comparison)).toEqual([null, null]);
  });

  it("measures a bodyweight Exercise's volume with the body weight when it is known", () => {
    const pullups = exercise("pullup", [set({ loadKg: null, amount: 10 })], { loadType: "bodyweight" });
    expect(sessionReport(session([pullups]), null, 80).volumeKg).toBe(800);
    expect(sessionReport(session([pullups]), null, null).volumeKg).toBe(0);
  });
});

const LOAD_TYPES: readonly LoadType[] = ["external", "bodyweight", "assisted", "time", "distance"];

/** A Hard Set the way its Load Type records it: reps with a load, seconds, or km. */
const setFor = (loadType: LoadType, overrides: Partial<ReportSetLog> = {}): ReportSetLog => {
  const measure = measureFor(loadType);
  return set({ measure, amount: measure === "km" ? 5 : 10, loadKg: loadType === "distance" ? null : 20, ...overrides });
};

describe("Session Report comparison across a changed Load Type", () => {
  const compare = (now: LoadType, before: LoadType) => {
    const current = session([exercise("x", [setFor(now), setFor(now)], { loadType: now })]);
    const previous = session([exercise("x", [setFor(before)], { loadType: before })]);
    return sessionReport(current, previous, null).exercises[0].comparison;
  };

  it("compares the amount only when both Load Types count the same measure, and the load only when the Load Type is the same", () => {
    // Every ordered pair of the five Load Types: 5 identical, 14 that change the measure, 6 that keep reps but change the load's meaning.
    const outcomes = LOAD_TYPES.flatMap((now) => LOAD_TYPES.map((before) => ({ now, before, comparison: compare(now, before) })));
    expect(outcomes).toHaveLength(25);
    for (const { now, before, comparison } of outcomes) {
      const sameMeasure = measureFor(now) === measureFor(before);
      const sameLoad = now === before && now !== "distance";
      expect({ pair: `${before} -> ${now}`, amount: comparison?.amount != null, load: comparison?.load != null }).toEqual({
        pair: `${before} -> ${now}`,
        amount: sameMeasure,
        load: sameLoad,
      });
    }
    expect(outcomes.filter((o) => measureFor(o.now) !== measureFor(o.before))).toHaveLength(14);
    expect(outcomes.filter((o) => o.now !== o.before && measureFor(o.now) === "reps" && measureFor(o.before) === "reps")).toHaveLength(6);
  });

  it("does not call reps better or worse than seconds, nor a load better than another kind of load", () => {
    expect(compare("time", "external")).toBeNull();
    expect(compare("distance", "bodyweight")).toBeNull();
    expect(compare("external", "assisted")).toEqual({ amount: { total: 20, previous: 10, verdict: "better" }, load: null });
    expect(compare("assisted", "bodyweight")?.load).toBeNull();
  });

  it("compares a weighted hold's load, and says nothing of load for an unweighted hold or a distance", () => {
    const hold = (kg: number | null, seconds: number) =>
      session([exercise("plank", [setFor("time", { loadKg: kg, amount: seconds })], { loadType: "time" })]);
    expect(sessionReport(hold(10, 45), hold(5, 60), null).exercises[0].comparison).toEqual({
      load: { kg: 10, previousKg: 5, verdict: "better" },
      amount: { total: 45, previous: 60, verdict: "worse" },
    });
    expect(sessionReport(hold(5, 45), hold(null, 45), null).exercises[0].comparison?.load).toEqual({
      kg: 5,
      previousKg: 0,
      verdict: "better",
    });
    expect(sessionReport(hold(null, 50), hold(null, 45), null).exercises[0].comparison).toEqual({
      load: null,
      amount: { total: 50, previous: 45, verdict: "better" },
    });
  });
});

describe("Session Report of an Exercise that occurs more than once in a Session", () => {
  const twice = (...perOccurrence: ReportSetLog[][]) => session(perOccurrence.map((logs) => exercise("bench", logs)));

  it("is one row: its Hard Sets and volume are totalled over every occurrence", () => {
    const report = sessionReport(
      twice([set({ loadKg: 60, amount: 8 })], [set({ loadKg: 50, amount: 10 }), set({ setType: "warm-up" })]),
      null,
      null,
    );
    expect(report.exercises).toHaveLength(1);
    expect(report.exercises[0]).toMatchObject({ exerciseId: "bench", hardSets: 2, volumeKg: 480 + 500 });
    expect(report.hardSets).toBe(2);
    expect(report.volumeKg).toBe(980);
  });

  it("is compared once, over the occurrences of both Sessions together", () => {
    const previous = twice([set({ loadKg: 60, amount: 8 })], [set({ loadKg: 65, amount: 6 })]);
    const current = twice([set({ loadKg: 60, amount: 8 })], [set({ loadKg: 62.5, amount: 8 })], [set({ loadKg: 55, amount: 4 })]);
    const { exercises } = sessionReport(current, previous, null);
    expect(exercises).toHaveLength(1);
    expect(exercises[0].comparison).toEqual({
      load: { kg: 62.5, previousKg: 65, verdict: "worse" },
      amount: { total: 20, previous: 14, verdict: "better" },
    });
  });

  it("keeps separate rows only for occurrences whose Load Types differ, each compared with its own Load Type", () => {
    const current = session([
      exercise("x", [set({ loadKg: 20, amount: 10 })], { loadType: "external" }),
      exercise("x", [set({ loadKg: 5, amount: 10 })], { loadType: "bodyweight" }),
      exercise("x", [set({ loadKg: 20, amount: 10 })], { loadType: "external" }),
    ]);
    const previous = session([exercise("x", [set({ loadKg: 15, amount: 10 })], { loadType: "external" })]);
    const { exercises } = sessionReport(current, previous, null);
    expect(exercises.map((e) => [e.loadType, e.hardSets])).toEqual([
      ["external", 2],
      ["bodyweight", 1],
    ]);
    expect(exercises[0].comparison?.load).toEqual({ kg: 20, previousKg: 15, verdict: "better" });
    expect(exercises[1].comparison?.load).toBeNull();
  });
});

describe("Session Report of distances", () => {
  const run = (...kms: number[]) =>
    session([
      exercise(
        "run",
        kms.map((km) => setFor("distance", { amount: km })),
        { loadType: "distance" },
      ),
    ]);
  const amountOf = (now: number[], before: number[]) => sessionReport(run(...now), run(...before), null).exercises[0].comparison?.amount;

  it("calls equivalent distances the same, however the legs add up in floating point", () => {
    expect(amountOf([0.1, 0.2], [0.3])).toEqual({ total: 0.3, previous: 0.3, verdict: "same" });
    expect(amountOf([0.7, 0.1], [0.8])).toEqual({ total: 0.8, previous: 0.8, verdict: "same" });
    expect(amountOf([1.1, 2.2], [3.3])).toMatchObject({ verdict: "same" });
    expect(amountOf([0.1, 0.1, 0.1], [0.3])).toMatchObject({ total: 0.3, verdict: "same" });
  });

  it("still tells a real difference, however small, better or worse", () => {
    expect(amountOf([0.1, 0.2], [0.35])).toMatchObject({ total: 0.3, verdict: "worse" });
    expect(amountOf([5.001], [5])).toMatchObject({ verdict: "better" });
    expect(amountOf([0.0000011], [0.000001])).toMatchObject({ verdict: "better" });
  });
});
