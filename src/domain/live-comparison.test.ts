import { describe, expect, it } from "vitest";
import { compareSet, recordsBySet, volumeAheadKg } from "./live-comparison";
import type { ExercisePerformance } from "./personal-records";
import { kg, type Kg } from "./units";

type Done = Parameters<typeof compareSet>[0];
const set = (loadKg: number | null, amount: number, changes: Partial<Done> = {}): Done =>
  ({
    loadType: "external",
    setType: "working",
    measure: "reps",
    amount,
    loadKg: loadKg === null ? null : kg(loadKg),
    rir: null,
    side: null,
    ...changes,
  }) as Done;

describe("a set against last time's at its position", () => {
  const compare = (now: Done, before: Done | null, bodyWeightKg: Kg | null = null) => compareSet(now, before, bodyWeightKg);

  it("goes by the amount at the same load", () => {
    expect(compare(set(60, 9), set(60, 8))).toEqual({ loadKg: 0, amount: 1, measure: "reps", verdict: "better" });
    expect(compare(set(60, 6), set(60, 8))).toMatchObject({ amount: -2, verdict: "worse" });
    expect(compare(set(60, 8), set(60, 8))).toMatchObject({ amount: 0, verdict: "same" });
  });

  it("goes by the Estimated 1RM at another load, so fewer reps of more load can be better", () => {
    expect(compare(set(65, 8), set(60, 10))).toEqual({ loadKg: 5, amount: -2, measure: "reps", verdict: "better" });
    expect(compare(set(62.5, 5), set(60, 10))).toMatchObject({ verdict: "worse" });
    expect(compare(set(55, 12), set(60, 6))).toMatchObject({ loadKg: -5, verdict: "better" });
  });

  it("goes by the load when there is no Estimated 1RM", () => {
    expect(compare(set(20, 20), set(15, 25))).toMatchObject({ verdict: "better" });
    const hold = { loadType: "time", measure: "seconds" } as Partial<Done>;
    expect(compare(set(10, 30, hold), set(5, 40, hold))).toMatchObject({ measure: "seconds", verdict: "better" });
    const assisted = { loadType: "assisted" } as Partial<Done>;
    expect(compare(set(20, 8, assisted), set(25, 8, assisted))).toMatchObject({ loadKg: -5, verdict: "better" });
    expect(compare(set(30, 8, assisted), set(25, 8, assisted))).toMatchObject({ verdict: "worse" });
  });

  it("reads no load as no added load", () => {
    const bodyweight = { loadType: "bodyweight" } as const;
    expect(compare(set(5, 6, bodyweight), set(null, 10, bodyweight), kg(80))).toMatchObject({ loadKg: 5, verdict: "worse" });
    expect(compare(set(null, 11, bodyweight), set(null, 10, bodyweight))).toMatchObject({ loadKg: 0, verdict: "better" });
  });

  it("does not carry floating point into a difference", () => {
    const run = { loadType: "distance", measure: "km" } as Partial<Done>;
    expect(compare(set(null, 0.3, run), set(null, 0.1 + 0.2, run))).toMatchObject({ amount: 0, verdict: "same" });
  });

  it("is nothing for a warm-up, without a set to compare with, or with one measured another way", () => {
    expect(compare(set(60, 8), null)).toBeNull();
    expect(compare(set(60, 8, { setType: "warm-up" }), set(60, 8))).toBeNull();
    expect(compare(set(60, 8), set(60, 8, { loadType: "bodyweight" }))).toBeNull();
    expect(compare(set(60, 8), set(60, 8, { loadType: "time", measure: "seconds" }))).toBeNull();
  });
});

describe("the volume ahead of last time at the same point", () => {
  it("counts only the sets logged so far that have one to compare with", () => {
    const sets = [
      { now: set(60, 9), before: set(60, 8) },
      { now: set(60, 10), before: null },
      { now: set(40, 10, { setType: "warm-up" }), before: set(40, 5) },
    ];
    expect(volumeAheadKg([{ loadType: "external", sets }], null)).toBe(60);
  });

  it("adds up the Exercises, and can be behind", () => {
    const one = { loadType: "external" as const, sets: [{ now: set(60, 8), before: set(60, 8) }] };
    const other = { loadType: "external" as const, sets: [{ now: set(20, 8), before: set(20, 12) }] };
    expect(volumeAheadKg([one], null)).toBe(0);
    expect(volumeAheadKg([one, other], null)).toBe(-80);
  });

  it("counts the body weight when it is known", () => {
    const bodyweight = { loadType: "bodyweight" } as const;
    const exercise = { loadType: "bodyweight" as const, sets: [{ now: set(null, 10, bodyweight), before: set(null, 8, bodyweight) }] };
    expect(volumeAheadKg([exercise], kg(80))).toBe(160);
    expect(volumeAheadKg([exercise], null)).toBeNull();
  });

  it("is nothing without a set that compares: none, a hold, or another Load Type", () => {
    const hold = set(null, 40, { loadType: "time", measure: "seconds" });
    expect(volumeAheadKg([], null)).toBeNull();
    expect(volumeAheadKg([{ loadType: "time", sets: [{ now: hold, before: hold }] }], null)).toBeNull();
    expect(
      volumeAheadKg([{ loadType: "external", sets: [{ now: set(60, 8), before: set(60, 8, { loadType: "bodyweight" }) }] }], null),
    ).toBeNull();
  });
});

describe("the Personal Records of a Session underway, set by set", () => {
  const performed = (sessionId: string, ...setLogs: Done[]): ExercisePerformance => ({
    sessionId,
    startedAt: 0,
    bodyWeightKg: null,
    loadType: "external",
    setLogs,
  });
  const underway = (...sets: Done[]) => ({
    ...performed("now"),
    setLogs: sets.map((s, i) => ({ ...s, id: `log${i + 1}` })),
  });
  const kinds = (records: ReturnType<typeof recordsBySet>) =>
    Object.fromEntries([...records].map(([id, found]) => [id, found.map((record) => record.kind)]));

  it("belong to the set that set them", () => {
    const history = [performed("before", set(60, 8), set(60, 7))];
    expect(kinds(recordsBySet(history, underway(set(60, 8), set(60, 9), set(60, 9))))).toEqual({ log2: ["reps", "estimated-1rm"] });
  });

  it("are set again by a later set that beats them", () => {
    const history = [performed("before", set(60, 8))];
    expect(kinds(recordsBySet(history, underway(set(62.5, 8), set(65, 8))))).toEqual({
      log1: ["load", "estimated-1rm"],
      log2: ["load", "estimated-1rm"],
    });
  });

  it("are none for a warm-up, for the first Session of an Exercise, or for another Load Type's history", () => {
    const heavy = set(100, 8, { setType: "warm-up" });
    expect(recordsBySet([performed("before", set(60, 8))], underway(heavy)).size).toBe(0);
    expect(recordsBySet([], underway(set(60, 8))).size).toBe(0);
    expect(recordsBySet([{ ...performed("before", set(60, 8)), loadType: "assisted" }], underway(set(62.5, 8))).size).toBe(0);
  });

  it("leave the Session's volume to its report", () => {
    const history = [performed("before", set(60, 8))];
    expect(recordsBySet(history, underway(set(60, 8), set(60, 8))).size).toBe(0);
  });
});
