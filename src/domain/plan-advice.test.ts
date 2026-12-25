import { describe, expect, it } from "vitest";
import { planAdvice, type AdvisedSession, type AdvisedSlot, type SessionEffort } from "./plan-advice";
import type { SetPrescription } from "./set-prescription";
import { kg } from "./units";

const range = { min: 6, max: 12 };
const slot = (id: string, sets: number, changes: Partial<AdvisedSlot> = {}): AdvisedSlot => ({
  id,
  exerciseName: id,
  primaryMuscles: [`${id} muscle`],
  sets,
  supersetId: null,
  ...changes,
});
const prescription = (sets: number): SetPrescription => ({
  sets,
  measure: "reps",
  min: 6,
  max: 10,
  rir: null,
  restSeconds: 120,
  loadKg: null,
});
/** A Session of these slots, every set 8 reps unless `reps` says otherwise. */
const session = (effort: SessionEffort | null, slots: readonly AdvisedSlot[], reps: Record<string, number[]> = {}): AdvisedSession => ({
  effort,
  exercises: slots.map(({ id, sets }) => ({
    exerciseSlotId: id,
    prescription: prescription(sets),
    setLogs: (reps[id] ?? Array.from({ length: sets }, () => 8)).map((amount) => ({
      setType: "working",
      measure: "reps",
      amount,
      loadKg: kg(40),
      side: null,
    })),
  })),
});
const advise = (efforts: (SessionEffort | null)[], slots: AdvisedSlot[], weekly: number[], reps?: Record<string, number[]>) =>
  planAdvice({
    sessions: efforts.map((effort) => session(effort, slots, reps)),
    slots,
    weeklySets: new Map(slots.map((s, i) => [s.primaryMuscles[0], weekly[i]])),
    range,
  });

describe("planAdvice", () => {
  it("waits for two answers in a row", () => {
    const slots = [slot("Bench", 3)];
    expect(advise([5], slots, [3])).toEqual({ kind: "wait", sessions: 1 });
    expect(advise([5, null], slots, [3])).toEqual({ kind: "wait", sessions: 1 });
    expect(advise([null, 5], slots, [3])).toEqual({ kind: "wait", sessions: 2 });
  });

  it("starts again after the sets changed", () => {
    const now = [slot("Bench", 4)];
    const sessions = [session(5, now), session(5, [slot("Bench", 3)])];
    expect(planAdvice({ sessions, slots: now, weeklySets: new Map([["Bench muscle", 4]]), range })).toEqual({ kind: "wait", sessions: 1 });
  });

  it("adds one set for the muscle furthest under its range when both Sessions left room", () => {
    expect(advise([5, 3], [slot("Bench", 3), slot("Row", 2)], [5, 2])).toEqual({
      kind: "add-set",
      slotId: "Row",
      exerciseName: "Row",
      from: 2,
      to: 3,
      muscle: "Row muscle",
      weeklySets: 2,
    });
  });

  it("adds none to an Exercise that fell short, a Superset, or one with as many sets as a slot takes", () => {
    expect(advise([5, 5], [slot("Bench", 3)], [3], { Bench: [8, 7, 5] })).toEqual({ kind: "keep" });
    expect(advise([5, 5], [slot("Bench", 3)], [3], { Bench: [10, 8, 7] })).toEqual({ kind: "keep" });
    expect(advise([5, 5], [slot("Bench", 3, { supersetId: "s" })], [3])).toEqual({ kind: "keep" });
    expect(advise([5, 5], [slot("Bench", 5)], [5])).toEqual({ kind: "keep" });
  });

  it("adds none to an Exercise that was not done, nor one that takes another muscle over its range", () => {
    expect(advise([5, 5], [slot("Bench", 3)], [3], { Bench: [] })).toEqual({ kind: "keep" });
    const both = [slot("Bench", 3, { primaryMuscles: ["chest", "triceps"] })];
    const weeklySets = new Map([
      ["chest", 3],
      ["triceps", 12],
    ]);
    expect(planAdvice({ sessions: [session(5, both), session(5, both)], slots: both, weeklySets, range })).toEqual({ kind: "keep" });
  });

  it("keeps a plan inside its range, and one the answers disagree on", () => {
    expect(advise([5, 5], [slot("Bench", 3)], [6])).toEqual({ kind: "keep" });
    expect(advise([7, 5], [slot("Bench", 3)], [3])).toEqual({ kind: "keep" });
  });

  it("takes a set from the Exercise that fell short after two very hard Sessions", () => {
    const slots = [slot("Bench", 4), slot("Row", 3)];
    expect(advise([10, 7], slots, [9, 8], { Row: [8, 6, 5] })).toMatchObject({ kind: "remove-set", slotId: "Row", from: 3, to: 2 });
    expect(advise([10, 7], slots, [9, 8])).toMatchObject({ kind: "remove-set", slotId: "Bench", from: 4, to: 3, weeklySets: 9 });
  });

  it("asks for less weight when no set can go", () => {
    expect(advise([7, 7], [slot("Bench", 4)], [6])).toEqual({ kind: "lighter" });
    expect(advise([7, 7], [slot("Bench", 2)], [10])).toEqual({ kind: "lighter" });
  });
});
