import { describe, expect, it } from "vitest";
import type { LoadType } from "./exercise-enrichment";
import { isHardSet } from "./progression";
import { measureFor, measured, type Measure } from "./set-prescription";
import {
  comparableSessions,
  compareSessions,
  hardSetCount,
  sessionReport,
  setVolumeKg,
  totalsChange,
  volumeKg,
  type ReportExercise,
  type ReportSession,
  type ReportSetLog,
} from "./session-report";
import { kg, type Kg } from "./units";

/** What a test says differently of a fixture, its amount a plain number of the measure it names. */
type Overrides<T> = Partial<Omit<T, "measure" | "amount">> & { measure?: Measure; amount?: number };

const set = ({ measure = "reps", amount = 8, ...overrides }: Overrides<ReportSetLog> = {}): ReportSetLog => ({
  setType: "working",
  loadKg: kg(60),
  ...measured(measure, { amount }),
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
    expect(isHardSet({ setType: "warm-up" })).toBe(false);
    for (const setType of ["working", "drop", "failure"] as const) expect(isHardSet({ setType })).toBe(true);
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
    expect(setVolumeKg(set({ loadKg: kg(62.5), amount: 8 }), "external", null)).toBe(500);
    expect(setVolumeKg(set({ loadKg: kg(0), amount: 12 }), "external", null)).toBe(0);
  });

  it("sums every Set Log of an Exercise logged per side, so both sides count", () => {
    const sides = [
      set({ loadKg: kg(20), amount: 10 }),
      set({ loadKg: kg(20), amount: 10 }),
      set({ loadKg: kg(22.5), amount: 8 }),
      set({ loadKg: kg(22.5), amount: 8 }),
    ];
    expect(volumeKg(sides, "external", null)).toBe(200 + 200 + 180 + 180);
  });

  it("counts Hard Sets only: a warm-up adds nothing", () => {
    expect(volumeKg([set({ setType: "warm-up", loadKg: kg(40), amount: 10 }), set({ loadKg: kg(60), amount: 8 })], "external", null)).toBe(
      480,
    );
    expect(volumeKg([set({ setType: "drop", loadKg: kg(40), amount: 10 })], "external", null)).toBe(400);
  });

  it("of a bodyweight Exercise moves the body weight plus any added load when the body weight is known", () => {
    expect(setVolumeKg(set({ loadKg: kg(10), amount: 5 }), "bodyweight", kg(80))).toBe(450);
    expect(setVolumeKg(set({ loadKg: null, amount: 10 }), "bodyweight", kg(80))).toBe(800);
  });

  it("of a bodyweight Exercise counts only the added load when the body weight is unknown", () => {
    expect(setVolumeKg(set({ loadKg: kg(10), amount: 5 }), "bodyweight", null)).toBe(50);
    expect(setVolumeKg(set({ loadKg: null, amount: 10 }), "bodyweight", null)).toBe(0);
  });

  it("of an assisted Exercise moves the body weight less the assistance, and counts nothing when the body weight is unknown", () => {
    expect(setVolumeKg(set({ loadKg: kg(30), amount: 10 }), "assisted", kg(80))).toBe(500);
    expect(setVolumeKg(set({ loadKg: null, amount: 10 }), "assisted", kg(80))).toBe(800);
    expect(setVolumeKg(set({ loadKg: kg(100), amount: 10 }), "assisted", kg(80))).toBe(0);
    expect(setVolumeKg(set({ loadKg: kg(30), amount: 10 }), "assisted", null)).toBe(0);
  });

  it("of a hold or a distance is not a load × reps, so it counts nothing", () => {
    expect(setVolumeKg(set({ measure: "seconds", amount: 45, loadKg: kg(10) }), "time", kg(80))).toBe(0);
    expect(setVolumeKg(set({ measure: "km", amount: 5, loadKg: null }), "distance", kg(80))).toBe(0);
  });
});

describe("Session Report", () => {
  const bench = (...logs: ReportSetLog[]) => exercise("bench", logs);
  const row = exercise("row", [set({ loadKg: kg(50), amount: 10 }), set({ loadKg: kg(50), amount: 10 })]);

  it("gives the duration, Hard Sets and volume per Exercise and in total", () => {
    const report = sessionReport(
      session([
        bench(
          set({ setType: "warm-up", loadKg: kg(40), amount: 10 }),
          set({ loadKg: kg(60), amount: 8 }),
          set({ loadKg: kg(60), amount: 7 }),
        ),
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
      bench(set({ loadKg: kg(60), amount: 8 }), set({ loadKg: kg(60), amount: 8 })),
      exercise("row", [set({ loadKg: kg(55), amount: 10 })]),
    ]);
    const current = session([
      bench(set({ loadKg: kg(62.5), amount: 6 }), set({ loadKg: kg(62.5), amount: 6 })), // heavier, fewer reps in total (12 against 16)
      exercise("row", [set({ loadKg: kg(55), amount: 12 })]), // same load, more reps
    ]);
    const report = sessionReport(current, previous, null);
    expect(report.comparesWithPrevious).toBe(true);
    expect(report.exercises[0].comparison).toEqual({
      load: { kg: 62.5, previousKg: 60, verdict: "better" },
      amount: { measure: "reps", total: 12, previous: 16, verdict: "worse" },
    });
    expect(report.exercises[1].comparison).toMatchObject({ load: { verdict: "same" }, amount: { verdict: "better" } });
  });

  it("ignores warm-ups when comparing", () => {
    const previous = session([bench(set({ loadKg: kg(60), amount: 8 }))]);
    const current = session([bench(set({ setType: "warm-up", loadKg: kg(100), amount: 20 }), set({ loadKg: kg(60), amount: 8 }))]);
    expect(sessionReport(current, previous, null).exercises[0].comparison).toMatchObject({
      load: { verdict: "same" },
      amount: { verdict: "same" },
    });
  });

  it("calls less assistance a better load", () => {
    const assisted = (kilos: number) => exercise("pullup", [set({ loadKg: kg(kilos), amount: 8 })], { loadType: "assisted" });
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
    expect(sessionReport(session([pullups]), null, kg(80)).volumeKg).toBe(800);
    expect(sessionReport(session([pullups]), null, null).volumeKg).toBe(0);
  });
});

const LOAD_TYPES: readonly LoadType[] = ["external", "bodyweight", "assisted", "time", "distance"];

/** A Hard Set the way its Load Type records it: reps with a load, seconds, or km. */
const setFor = (loadType: LoadType, overrides: Overrides<ReportSetLog> = {}): ReportSetLog => {
  const measure = measureFor(loadType);
  return set({ measure, amount: measure === "km" ? 5 : 10, loadKg: loadType === "distance" ? null : kg(20), ...overrides });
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
    expect(compare("external", "assisted")).toEqual({
      amount: { measure: "reps", total: 20, previous: 10, verdict: "better" },
      load: null,
    });
    expect(compare("assisted", "bodyweight")?.load).toBeNull();
  });

  it("compares a weighted hold's load, and says nothing of load for an unweighted hold or a distance", () => {
    const hold = (kilos: number | null, seconds: number) =>
      session([exercise("plank", [setFor("time", { loadKg: kilos === null ? null : kg(kilos), amount: seconds })], { loadType: "time" })]);
    expect(sessionReport(hold(10, 45), hold(5, 60), null).exercises[0].comparison).toEqual({
      load: { kg: 10, previousKg: 5, verdict: "better" },
      amount: { measure: "seconds", total: 45, previous: 60, verdict: "worse" },
    });
    expect(sessionReport(hold(5, 45), hold(null, 45), null).exercises[0].comparison?.load).toEqual({
      kg: 5,
      previousKg: 0,
      verdict: "better",
    });
    expect(sessionReport(hold(null, 50), hold(null, 45), null).exercises[0].comparison).toEqual({
      load: null,
      amount: { measure: "seconds", total: 50, previous: 45, verdict: "better" },
    });
  });
});

describe("Session Report of an Exercise that occurs more than once in a Session", () => {
  const twice = (...perOccurrence: ReportSetLog[][]) => session(perOccurrence.map((logs) => exercise("bench", logs)));

  it("is one row: its Hard Sets and volume are totalled over every occurrence", () => {
    const report = sessionReport(
      twice([set({ loadKg: kg(60), amount: 8 })], [set({ loadKg: kg(50), amount: 10 }), set({ setType: "warm-up" })]),
      null,
      null,
    );
    expect(report.exercises).toHaveLength(1);
    expect(report.exercises[0]).toMatchObject({ exerciseId: "bench", hardSets: 2, volumeKg: 480 + 500 });
    expect(report.hardSets).toBe(2);
    expect(report.volumeKg).toBe(980);
  });

  it("is compared once, over the occurrences of both Sessions together", () => {
    const previous = twice([set({ loadKg: kg(60), amount: 8 })], [set({ loadKg: kg(65), amount: 6 })]);
    const current = twice(
      [set({ loadKg: kg(60), amount: 8 })],
      [set({ loadKg: kg(62.5), amount: 8 })],
      [set({ loadKg: kg(55), amount: 4 })],
    );
    const { exercises } = sessionReport(current, previous, null);
    expect(exercises).toHaveLength(1);
    expect(exercises[0].comparison).toEqual({
      load: { kg: 62.5, previousKg: 65, verdict: "worse" },
      amount: { measure: "reps", total: 20, previous: 14, verdict: "better" },
    });
  });

  it("keeps separate rows only for occurrences whose Load Types differ, each compared with its own Load Type", () => {
    const current = session([
      exercise("x", [set({ loadKg: kg(20), amount: 10 })], { loadType: "external" }),
      exercise("x", [set({ loadKg: kg(5), amount: 10 })], { loadType: "bodyweight" }),
      exercise("x", [set({ loadKg: kg(20), amount: 10 })], { loadType: "external" }),
    ]);
    const previous = session([exercise("x", [set({ loadKg: kg(15), amount: 10 })], { loadType: "external" })]);
    const { exercises } = sessionReport(current, previous, null);
    expect(exercises.map((e) => [e.loadType, e.hardSets])).toEqual([
      ["external", 2],
      ["bodyweight", 1],
    ]);
    expect(exercises[0].comparison?.load).toEqual({ kg: 20, previousKg: 15, verdict: "better" });
    // The previous external reps are the external row's alone.
    expect(exercises[1].comparison).toBeNull();
  });
});

describe("Session Report of distances", () => {
  const run = (...kms: number[]) =>
    session([
      exercise(
        "run",
        kms.map((kilometres) => setFor("distance", { amount: kilometres })),
        { loadType: "distance" },
      ),
    ]);
  const amountOf = (now: number[], before: number[]) => sessionReport(run(...now), run(...before), null).exercises[0].comparison?.amount;

  it("calls equivalent distances the same, however the legs add up in floating point", () => {
    expect(amountOf([0.1, 0.2], [0.3])).toEqual({ measure: "km", total: 0.3, previous: 0.3, verdict: "same" });
    expect(amountOf([0.7, 0.1], [0.8])).toEqual({ measure: "km", total: 0.8, previous: 0.8, verdict: "same" });
    expect(amountOf([1.1, 2.2], [3.3])).toMatchObject({ verdict: "same" });
    expect(amountOf([0.1, 0.1, 0.1], [0.3])).toMatchObject({ total: 0.3, verdict: "same" });
  });

  it("still tells a real difference, however small, better or worse", () => {
    expect(amountOf([0.1, 0.2], [0.35])).toMatchObject({ total: 0.3, verdict: "worse" });
    expect(amountOf([5.001], [5])).toMatchObject({ verdict: "better" });
    expect(amountOf([0.0000011], [0.000001])).toMatchObject({ verdict: "better" });
  });
});

describe("Session Report of an Exercise saved under several Load Types", () => {
  const REP_TYPES = ["external", "bodyweight", "assisted"] as const;
  const subsets = [1, 2, 3, 4, 5, 6, 7].map((mask) => REP_TYPES.filter((_, i) => mask & (1 << i)));
  /** One set of a distinct number of reps per Load Type, so a total names the sets in it. */
  const REPS = { external: 1, bodyweight: 10, assisted: 100 } as const;
  const under = (types: readonly (typeof REP_TYPES)[number][]) =>
    session(types.map((loadType) => exercise("x", [set({ loadKg: kg(20), amount: REPS[loadType] })], { loadType })));
  const rows = (now: readonly (typeof REP_TYPES)[number][], before: readonly (typeof REP_TYPES)[number][]) =>
    sessionReport(under(now), under(before), null).exercises;

  it("never counts a previous set in two rows' comparisons, whichever rep-counting Load Types either Session saved", () => {
    for (const now of subsets) {
      for (const before of subsets) {
        const claimed = rows(now, before).map((row) => row.comparison?.amount?.previous ?? 0);
        const all = before.reduce((n, t) => n + REPS[t], 0);
        const total = claimed.reduce((n, c) => n + c, 0);
        expect({ now, before, within: total <= all }).toEqual({ now, before, within: true });
      }
    }
  });

  it("compares a row with its own Load Type's previous sets alone when there are any", () => {
    expect(rows(["external"], ["external", "assisted"])[0].comparison?.amount?.previous).toBe(1);
    expect(rows(["external", "bodyweight"], ["external"]).map((r) => r.comparison?.amount?.previous ?? null)).toEqual([1, null]);
  });

  it("compares a single row with the reps of every previous Load Type when its own was not among them", () => {
    expect(rows(["external"], ["bodyweight", "assisted"])[0].comparison?.amount?.previous).toBe(110);
  });

  it("compares neither of two rows with reps that belong to no particular one of them", () => {
    expect(rows(["external", "bodyweight"], ["assisted"]).map((r) => r.comparison)).toEqual([null, null]);
  });

  it("does not count a row without Hard Sets as sharing the previous reps", () => {
    const current = session([
      exercise("x", [set({ amount: 8 })], { loadType: "external" }),
      exercise("x", [set({ setType: "warm-up" })], { loadType: "bodyweight" }),
    ]);
    expect(sessionReport(current, under(["assisted"]), null).exercises[0].comparison?.amount?.previous).toBe(100);
  });
});

describe("Session Report of loads equal but for floating point", () => {
  it("calls them the same, for every Load Type with a load", () => {
    for (const loadType of ["external", "bodyweight", "assisted", "time"] as const) {
      const at = (loadKg: number) => session([exercise("x", [setFor(loadType, { loadKg: kg(loadKg) })], { loadType })]);
      for (const [a, b] of [
        [0.1 + 0.2, 0.3],
        [20 + 2.5 * 1.0000000000000002, 22.5],
        [(135 / 2.2046226218) * 1.0000000000000002, 135 / 2.2046226218],
      ]) {
        expect(sessionReport(at(a), at(b), null).exercises[0].comparison?.load?.verdict).toBe("same");
        expect(sessionReport(at(b), at(a), null).exercises[0].comparison?.load?.verdict).toBe("same");
      }
    }
  });

  it("still tells loads a gram apart", () => {
    const at = (loadKg: number) => session([exercise("x", [set({ loadKg: kg(loadKg) })])]);
    expect(sessionReport(at(60.001), at(60), null).exercises[0].comparison?.load?.verdict).toBe("better");
  });
});

describe("Session Report of an Exercise repeated on one side only, or split into legs", () => {
  const once = (reps: number) => session([exercise("bench", [set({ amount: reps })])]);
  const twice = (a: number, b: number) => session([exercise("bench", [set({ amount: a })]), exercise("bench", [set({ amount: b })])]);

  it("is one row compared with all of them, whichever Session repeated it", () => {
    for (const [now, before, total, previous] of [
      [twice(5, 6), once(8), 11, 8],
      [once(8), twice(5, 6), 8, 11],
    ] as const) {
      const { exercises } = sessionReport(now, before, null);
      expect(exercises).toHaveLength(1);
      expect(exercises[0].comparison?.amount).toMatchObject({ total, previous });
    }
  });

  it("sums distances spread over occurrences and many legs to the same total, in either order", () => {
    const legs = (...kms: number[]) =>
      session(kms.map((kilometres) => exercise("run", [setFor("distance", { amount: kilometres })], { loadType: "distance" })));
    const hundred = Array.from({ length: 100 }, () => 0.1);
    for (const [a, b] of [
      [legs(0.1, 0.2), legs(0.3)],
      [legs(...hundred), legs(10)],
      [legs(0.2, 0.1), legs(0.1, 0.2)],
    ]) {
      expect(sessionReport(a, b, null).exercises[0].comparison?.amount?.verdict).toBe("same");
      expect(sessionReport(b, a, null).exercises[0].comparison?.amount?.verdict).toBe("same");
    }
  });
});

describe("comparing two Sessions side by side", () => {
  const unknown = () => null;
  const monday = (exercises: ReportExercise[]) => session(exercises, { startedAt: 1_000_000 });
  const friday = (exercises: ReportExercise[]) => session(exercises, { startedAt: 9_000_000 });

  it("puts the earlier Session first whichever is asked for, and calls the later one better, worse or same per measure", () => {
    const before = monday([exercise("bench", [set({ loadKg: kg(60), amount: 8 }), set({ loadKg: kg(60), amount: 8 })])]);
    const after = friday([
      exercise("bench", [
        set({ setType: "warm-up", loadKg: kg(100) }),
        set({ loadKg: kg(62.5), amount: 6 }),
        set({ loadKg: kg(62.5), amount: 6 }),
      ]),
    ]);
    for (const comparison of [compareSessions(before, after, unknown), compareSessions(after, before, unknown)]) {
      expect(comparison.earlier).toBe(before);
      expect(comparison.later).toBe(after);
      expect(comparison.rows).toEqual([
        {
          exerciseId: "bench",
          exerciseName: "bench",
          loadType: "external",
          earlier: { hardSets: 2, loadKg: 60, measure: "reps", amount: 16, volumeKg: 960 },
          later: { hardSets: 2, loadKg: 62.5, measure: "reps", amount: 12, volumeKg: 750 },
          verdicts: { hardSets: "same", load: "better", amount: "worse", volumeKg: "worse" },
        },
      ]);
    }
  });

  it("shows an Exercise only one Session performed with no verdict, the later Session's Exercises first", () => {
    const { rows } = compareSessions(
      monday([exercise("row", [set()]), exercise("curl", [set({ setType: "warm-up" })])]),
      friday([exercise("bench", [set()]), exercise("curl", [])]),
      unknown,
    );
    expect(rows.map((r) => [r.exerciseId, r.earlier?.hardSets ?? null, r.later?.hardSets ?? null, r.verdicts])).toEqual([
      ["bench", null, 1, null],
      ["row", 1, null, null],
    ]);
  });

  it("sums both sides of a unilateral Exercise and every occurrence of an Exercise", () => {
    const { rows } = compareSessions(
      monday([exercise("curl", [set({ loadKg: kg(12), amount: 10 })])]),
      friday([exercise("curl", [set({ loadKg: kg(12), amount: 10 })]), exercise("curl", [set({ loadKg: kg(12), amount: 9 })])]),
      unknown,
    );
    expect(rows[0].later).toEqual({ hardSets: 2, loadKg: 12, measure: "reps", amount: 19, volumeKg: 228 });
    expect(rows[0].verdicts?.amount).toBe("better");
  });

  it("never compares Set Logs from before a Load Type change with those after it: each is a row of its own, as logged", () => {
    const { rows } = compareSessions(
      monday([exercise("dips", [set({ loadKg: kg(50), amount: 10 })])]),
      friday([exercise("dips", [set({ loadKg: kg(5), amount: 8 })], { loadType: "bodyweight" })]),
      unknown,
    );
    expect(rows.map((r) => [r.loadType, r.earlier?.loadKg ?? null, r.later?.loadKg ?? null, r.verdicts])).toEqual([
      ["bodyweight", null, 5, null],
      ["external", 50, null, null],
    ]);
  });

  it("calls less assistance better, and gives an assisted Exercise volume only when body weight is known", () => {
    const sessions = [
      monday([exercise("pull-up", [set({ loadKg: kg(30), amount: 5 })], { loadType: "assisted" })]),
      friday([exercise("pull-up", [set({ loadKg: kg(20), amount: 5 })], { loadType: "assisted" })]),
    ] as const;
    expect(compareSessions(...sessions, unknown).rows[0]).toMatchObject({
      later: { loadKg: 20, volumeKg: null },
      verdicts: { load: "better", amount: "same", volumeKg: null },
    });
    expect(compareSessions(...sessions, () => kg(80)).rows[0]).toMatchObject({
      earlier: { volumeKg: 250 },
      later: { volumeKg: 300 },
      verdicts: { volumeKg: "better" },
    });
  });

  it("measures each Session with its own body weight, and with none when either is unknown", () => {
    const dips = [exercise("dip", [set({ loadKg: kg(10), amount: 5 })], { loadType: "bodyweight" })];
    const volumes = (bodyWeightOn: (time: number) => Kg | null) => {
      const [row] = compareSessions(monday(dips), friday(dips), bodyWeightOn).rows;
      return [row.earlier?.volumeKg, row.later?.volumeKg, row.verdicts?.volumeKg];
    };
    expect(volumes((time) => kg(time < 5_000_000 ? 80 : 82))).toEqual([450, 460, "better"]);
    expect(volumes((time) => (time < 5_000_000 ? null : kg(82)))).toEqual([50, 50, "same"]);
    expect(volumes((time) => (time < 5_000_000 ? kg(80) : null))).toEqual([50, 50, "same"]);
  });

  it("has no load or volume for a distance, and a load for a hold only when one was recorded", () => {
    const hold = (loadKg: number | null) =>
      exercise("plank", [set({ measure: "seconds", amount: 45, loadKg: loadKg === null ? null : kg(loadKg) })], { loadType: "time" });
    const carry = exercise("carry", [set({ measure: "km", amount: 0.3, loadKg: kg(40) })], { loadType: "distance" });
    const { rows } = compareSessions(monday([hold(null), carry]), friday([hold(null), carry]), unknown);
    expect(rows.map((r) => r.later)).toEqual([
      { hardSets: 1, loadKg: null, measure: "seconds", amount: 45, volumeKg: null },
      { hardSets: 1, loadKg: null, measure: "km", amount: 0.3, volumeKg: null },
    ]);
    expect(rows[0].verdicts).toEqual({ hardSets: "same", load: null, amount: "same", volumeKg: null });
    const loaded = compareSessions(monday([hold(null)]), friday([hold(10)]), unknown).rows[0];
    expect([loaded.earlier?.loadKg, loaded.later?.loadKg, loaded.verdicts?.load]).toEqual([0, 10, "better"]);
  });

  const held = (loadKg: number | null) =>
    exercise("plank", [set({ measure: "seconds", amount: 45, loadKg: loadKg === null ? null : kg(loadKg) })], { loadType: "time" });

  it("compares a hold's load that only the earlier Session recorded, as down to 0 kg", () => {
    const [row] = compareSessions(monday([held(10)]), friday([held(null)]), unknown).rows;
    expect([row.earlier?.loadKg, row.later?.loadKg, row.verdicts?.load]).toEqual([10, 0, "worse"]);
  });

  it("shows no load for a hold done in only one of the Sessions without one", () => {
    for (const [before, after] of [
      [monday([held(null)]), friday([])],
      [monday([]), friday([held(null)])],
    ] as const) {
      const [row] = compareSessions(before, after, unknown).rows;
      expect((row.earlier ?? row.later)?.loadKg).toBeNull();
    }
  });

  it("offers the other Sessions of the same Workout Template, and none for a freestyle Session", () => {
    const of = (id: string, workoutTemplateId: string | null) => ({ id, workoutTemplateId });
    const all = [of("a", "upper"), of("b", "lower"), of("c", "upper"), of("d", null), of("e", null)];
    expect(comparableSessions(all[0], all)).toEqual([all[2]]);
    expect(comparableSessions(all[3], all)).toEqual([]);
  });
});

describe("Set Logs logged before the Exercise's Load Type changed", () => {
  it.each(["time", "distance"] as const)("adds no volume for reps of an Exercise that is now %s", (loadType) => {
    expect(volumeKg([set()], loadType, kg(80))).toBe(0);
  });

  it("adds no volume for a hold of an Exercise that now counts reps", () => {
    expect(volumeKg([set({ measure: "seconds", amount: 30, loadKg: kg(10) })], "external", null)).toBe(0);
  });
});

describe("volume and comparison edges", () => {
  it("does not add the body weight to an external load", () => {
    expect(setVolumeKg(set({ loadKg: kg(60), amount: 8 }), "external", kg(80))).toBe(480);
  });

  const comparisons = (now: ReportExercise[], before: ReportExercise[]) =>
    sessionReport(session(now), session(before), null).exercises.map((e) => e.comparison);

  it("takes an assisted Exercise's least assistance over several Hard Sets as its load", () => {
    const now = exercise("dip", [set({ loadKg: kg(30) }), set({ loadKg: kg(20) })], { loadType: "assisted" });
    const before = exercise("dip", [set({ loadKg: kg(25) }), set({ loadKg: kg(35) })], { loadType: "assisted" });
    expect(comparisons([now], [before])[0]?.load).toEqual({ kg: 20, previousKg: 25, verdict: "better" });
  });

  it("does not compare an Exercise done only as warm-ups this time", () => {
    expect(comparisons([exercise("bench", [set({ setType: "warm-up" })])], [exercise("bench", [set()])])).toEqual([null]);
  });

  it("compares reps across a changed Load Type when the only other row of the Exercise counts seconds", () => {
    const hold = exercise("dip", [set({ measure: "seconds", amount: 30, loadKg: null })], { loadType: "time" });
    const before = exercise("dip", [set({ amount: 6 })], { loadType: "bodyweight" });
    expect(comparisons([exercise("dip", [set({ amount: 8 })]), hold], [before])[0]?.amount).toEqual({
      measure: "reps",
      total: 8,
      previous: 6,
      verdict: "better",
    });
  });

  it("compares a hold's load when only some of its sets recorded one", () => {
    const held = (...loads: (number | null)[]) =>
      exercise(
        "carry",
        loads.map((loadKg) => set({ measure: "seconds", amount: 30, loadKg: loadKg === null ? null : kg(loadKg) })),
        { loadType: "time" },
      );
    expect(comparisons([held(10, null)], [held(null)])[0]?.load).toEqual({ kg: 10, previousKg: 0, verdict: "better" });
  });

  it("compares an unweighted bodyweight Exercise's load as 0 kg on both sides", () => {
    const unweighted = exercise("pull-up", [set({ loadKg: null })], { loadType: "bodyweight" });
    expect(comparisons([unweighted], [unweighted])[0]?.load).toEqual({ kg: 0, previousKg: 0, verdict: "same" });
  });
});

describe("a Session's totals against the one before", () => {
  const bench = (amount: number) => exercise("bench", [set({ setType: "warm-up" }), set({ amount }), set({ amount })]);
  const before = session([bench(8)], { startedAt: 0, endedAt: 50 * MINUTE });

  it("are more or less by time, Hard Sets and volume, warm-ups apart", () => {
    const now = session([bench(9), exercise("fly", [set({ loadKg: kg(10), amount: 10 })])]);
    expect(totalsChange(now, before, () => null)).toEqual({ durationMs: 2 * MINUTE, hardSets: 1, volumeKg: 220 });
    expect(totalsChange(session([]), before, () => null)).toEqual({ durationMs: 2 * MINUTE, hardSets: -2, volumeKg: -960 });
  });

  it("have no time to compare while either is unfinished", () => {
    expect(totalsChange(session([], { endedAt: null }), before, () => null).durationMs).toBeNull();
    expect(totalsChange(before, session([], { endedAt: null }), () => null).durationMs).toBeNull();
  });

  it("use the body weight of each day, and neither when one is unknown", () => {
    const dips = (startedAt: number) =>
      session([exercise("dip", [set({ loadKg: kg(10), amount: 5 })], { loadType: "bodyweight" })], { startedAt });
    const change = (then: number | null, now: number | null) =>
      totalsChange(dips(2), dips(1), (time) => (time === 1 ? then : now) as Kg | null).volumeKg;
    expect(change(80, 82)).toBe(10);
    expect(change(null, 82)).toBe(0);
    expect(change(80, null)).toBe(0);
  });
});
