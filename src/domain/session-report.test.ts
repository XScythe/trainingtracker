import { describe, expect, it } from "vitest";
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
      loadKg: 62.5,
      previousLoadKg: 60,
      load: "better",
      amount: 12,
      previousAmount: 16,
      reps: "worse",
    });
    expect(report.exercises[1].comparison).toMatchObject({ load: "same", reps: "better" });
  });

  it("ignores warm-ups when comparing", () => {
    const previous = session([bench(set({ loadKg: 60, amount: 8 }))]);
    const current = session([bench(set({ setType: "warm-up", loadKg: 100, amount: 20 }), set({ loadKg: 60, amount: 8 }))]);
    expect(sessionReport(current, previous, null).exercises[0].comparison).toMatchObject({ load: "same", reps: "same" });
  });

  it("calls less assistance a better load", () => {
    const assisted = (kg: number) => exercise("pullup", [set({ loadKg: kg, amount: 8 })], { loadType: "assisted" });
    expect(sessionReport(session([assisted(20)]), session([assisted(30)]), null).exercises[0].comparison).toMatchObject({ load: "better" });
    expect(sessionReport(session([assisted(40)]), session([assisted(30)]), null).exercises[0].comparison).toMatchObject({ load: "worse" });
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
