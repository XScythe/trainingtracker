import { describe, expect, it } from "vitest";
import { adaptRest, type AdaptiveRestInput } from "./adaptive-rest";
import { kg } from "./units";

type Set = AdaptiveRestInput["set"];
const set = (amount: number, changes: Partial<Set> = {}): Set =>
  ({ loadType: "external", setType: "working", measure: "reps", amount, loadKg: kg(60), rir: 2, side: null, ...changes }) as Set;
const prescription = { sets: 3, measure: "reps", min: 6, max: 10, rir: 2, restSeconds: 120, loadKg: null } as const;
const rest = (input: Partial<AdaptiveRestInput> & { set: Set }) =>
  adaptRest({ baseSeconds: 120, prescription, lastTime: null, setBefore: null, ...input });

describe("the rest after a set that went as planned", () => {
  it("is the prescribed one", () => {
    expect(rest({ set: set(8) })).toEqual({ seconds: 120, reason: null });
    expect(rest({ set: set(8), lastTime: set(8), setBefore: set(9) })).toEqual({ seconds: 120, reason: null });
  });

  it("is never shortened because the set was easy or better than last time", () => {
    expect(rest({ set: set(10, { rir: 5 }), lastTime: set(6) })).toEqual({ seconds: 120, reason: null });
  });

  it("keeps a prescribed rest that is not a whole number of steps", () => {
    expect(rest({ baseSeconds: 100, set: set(8) }).seconds).toBe(100);
  });
});

describe("the rest after a warm-up", () => {
  const warmUp = set(5, { setType: "warm-up", rir: null });

  it("is half the prescribed one, in steps of 15 seconds", () => {
    expect(rest({ set: warmUp })).toEqual({ seconds: 60, reason: "warm-up" });
    expect(rest({ baseSeconds: 150, set: warmUp }).seconds).toBe(75);
  });

  it("is not cut below 30 seconds, nor made longer than prescribed", () => {
    expect(rest({ baseSeconds: 45, set: warmUp })).toEqual({ seconds: 30, reason: "warm-up" });
    expect(rest({ baseSeconds: 30, set: warmUp })).toEqual({ seconds: 30, reason: null });
    expect(rest({ baseSeconds: 20, set: warmUp })).toEqual({ seconds: 20, reason: null });
  });

  it("is not made longer for few reps", () => {
    expect(rest({ set: set(2, { setType: "warm-up", rir: null }) }).reason).toBe("warm-up");
  });
});

describe("the rest after a set that took more than planned", () => {
  it("is a quarter longer after a set to failure, by its Set Type or its RIR", () => {
    expect(rest({ set: set(8, { rir: 0 }) })).toEqual({ seconds: 150, reason: "to-failure" });
    expect(rest({ set: set(8, { setType: "failure", rir: null }) })).toEqual({ seconds: 150, reason: "to-failure" });
    expect(rest({ prescription: null, set: set(8, { rir: 0 }) }).reason).toBe("to-failure");
  });

  it("is as prescribed after a set to failure the plan asked for", () => {
    expect(rest({ prescription: { ...prescription, rir: 0 }, set: set(8, { rir: 0 }) }).reason).toBeNull();
  });

  it("is longer after a set below the rep range, except a drop set", () => {
    expect(rest({ set: set(5) })).toEqual({ seconds: 150, reason: "below-range" });
    expect(rest({ set: set(6) }).reason).toBeNull();
    expect(rest({ set: set(5, { setType: "drop" }) }).reason).toBeNull();
    expect(rest({ prescription: null, set: set(5) }).reason).toBeNull();
  });

  it("is longer after 2 reps fewer than last time at the same load", () => {
    expect(rest({ set: set(7), lastTime: set(9) })).toEqual({ seconds: 150, reason: "fewer-than-last-time" });
    expect(rest({ set: set(8), lastTime: set(9) }).reason).toBeNull();
  });

  it("is longer after 3 reps fewer than the set before at the same load, as fatigue alone takes one or two", () => {
    expect(rest({ set: set(6), setBefore: set(9) })).toEqual({ seconds: 150, reason: "fewer-than-set-before" });
    expect(rest({ set: set(7), setBefore: set(9) }).reason).toBeNull();
  });

  it("does not compare sets of another load, Load Type or measure", () => {
    expect(rest({ set: set(6), lastTime: set(10, { loadKg: kg(55) }) }).reason).toBeNull();
    expect(rest({ set: set(6), lastTime: set(10, { loadType: "assisted" }) }).reason).toBeNull();
    const hold = { measure: "seconds", loadType: "time" } as const;
    expect(rest({ prescription: null, set: set(30, hold), lastTime: set(60, hold) }).reason).toBeNull();
  });

  it("adds up to half for several signs, and says the first", () => {
    expect(rest({ set: set(5, { rir: 0 }) })).toEqual({ seconds: 180, reason: "to-failure" });
    expect(rest({ set: set(5, { rir: 0 }), lastTime: set(9), setBefore: set(9) }).seconds).toBe(180);
  });

  it("is at least one step longer", () => {
    expect(rest({ baseSeconds: 30, set: set(8, { rir: 0 }) }).seconds).toBe(45);
  });

  it("is never made longer than 5 minutes, and keeps a longer prescribed one", () => {
    expect(rest({ baseSeconds: 270, set: set(5, { rir: 0 }) })).toEqual({ seconds: 300, reason: "to-failure" });
    expect(rest({ baseSeconds: 300, set: set(5, { rir: 0 }) })).toEqual({ seconds: 300, reason: null });
    expect(rest({ baseSeconds: 360, set: set(5, { rir: 0 }) })).toEqual({ seconds: 360, reason: null });
  });
});

it("leaves a rest of zero alone", () => {
  expect(rest({ baseSeconds: 0, set: set(5, { rir: 0 }) })).toEqual({ seconds: 0, reason: null });
  expect(rest({ baseSeconds: 0, set: set(5, { setType: "warm-up" }) })).toEqual({ seconds: 0, reason: null });
});
