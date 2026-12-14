import { describe, expect, it } from "vitest";
import {
  IDLE_REST_TIMER,
  REST_ADJUSTMENT_SECONDS,
  adjustRest,
  restAfterSet,
  restEndsAt,
  restRemainingSeconds,
  restTimerAt,
  settleRest,
  skipRest,
  startRest,
} from "./rest-timer";
import type { SupersetMember } from "./superset";

const NOW = 1_000_000;
const sec = (n: number) => n * 1000;

describe("Rest Timer state machine", () => {
  it("starts idle", () => {
    expect(IDLE_REST_TIMER).toEqual({ status: "idle" });
    expect(restRemainingSeconds(IDLE_REST_TIMER, NOW)).toBe(0);
  });

  it("runs for the rest from the moment it starts", () => {
    const timer = startRest(90, NOW);
    expect(timer).toEqual({ status: "running", endsAt: NOW + sec(90) });
    expect(restRemainingSeconds(timer, NOW)).toBe(90);
    expect(restRemainingSeconds(timer, NOW + sec(30))).toBe(60);
  });

  it("rounds a part second up, so 0 means done", () => {
    const timer = startRest(10, NOW);
    expect(restRemainingSeconds(timer, NOW + 9_001)).toBe(1);
    expect(restRemainingSeconds(timer, NOW + sec(10))).toBe(0);
  });

  it("does not start for a rest of zero", () => {
    expect(startRest(0, NOW)).toEqual(IDLE_REST_TIMER);
  });

  it("restarts from the new moment when started again", () => {
    expect(startRest(60, NOW + sec(5))).toEqual({ status: "running", endsAt: NOW + sec(65) });
  });

  it("adds and subtracts 15 seconds while running", () => {
    expect(REST_ADJUSTMENT_SECONDS).toBe(15);
    const timer = startRest(60, NOW);
    expect(adjustRest(timer, 15, NOW + sec(10))).toEqual({ status: "running", endsAt: NOW + sec(75) });
    const less = adjustRest(timer, -15, NOW + sec(10));
    expect(restRemainingSeconds(less, NOW + sec(10))).toBe(35);
  });

  it("never goes below zero: subtracting more than remains finishes the rest now", () => {
    const timer = startRest(60, NOW);
    const adjusted = adjustRest(timer, -15, NOW + sec(50));
    expect(adjusted).toEqual({ status: "done", endsAt: NOW + sec(50) });
    expect(restRemainingSeconds(adjusted, NOW + sec(50))).toBe(0);
    expect(restRemainingSeconds(adjusted, NOW + sec(99))).toBe(0);
  });

  it("subtracting exactly what remains finishes the rest", () => {
    expect(adjustRest(startRest(60, NOW), -15, NOW + sec(45)).status).toBe("done");
  });

  it("leaves an idle or finished timer alone when adjusted", () => {
    expect(adjustRest(IDLE_REST_TIMER, 15, NOW)).toEqual(IDLE_REST_TIMER);
    const done = { status: "done", endsAt: NOW } as const;
    expect(adjustRest(done, 15, NOW + sec(1))).toEqual(done);
  });

  it("skips to idle from running or done", () => {
    expect(skipRest(startRest(60, NOW))).toEqual(IDLE_REST_TIMER);
    expect(skipRest({ status: "done", endsAt: NOW })).toEqual(IDLE_REST_TIMER);
  });

  it("completes from a timestamp, not from ticks", () => {
    const timer = startRest(60, NOW);
    expect(settleRest(timer, NOW + sec(59))).toBe(timer);
    expect(settleRest(timer, NOW + sec(60))).toEqual({ status: "done", endsAt: NOW + sec(60) });
    // The app was killed for ten minutes: the next look still finds a finished rest that ended on time.
    expect(settleRest(timer, NOW + sec(600))).toEqual({ status: "done", endsAt: NOW + sec(60) });
    expect(settleRest(IDLE_REST_TIMER, NOW)).toEqual(IDLE_REST_TIMER);
  });
});

describe("Rest Timer persistence", () => {
  it("is stored as the moment the rest ends, or nothing when idle", () => {
    expect(restEndsAt(IDLE_REST_TIMER)).toBeNull();
    expect(restEndsAt(startRest(60, NOW))).toBe(NOW + sec(60));
    expect(restEndsAt({ status: "done", endsAt: NOW })).toBe(NOW);
  });

  it("comes back from the stored moment with the right remaining time", () => {
    const timer = restTimerAt(NOW + sec(60), NOW + sec(20));
    expect(timer.status).toBe("running");
    expect(restRemainingSeconds(timer, NOW + sec(20))).toBe(40);
  });

  it("comes back done when the stored moment has passed, and idle when nothing was stored", () => {
    expect(restTimerAt(NOW, NOW + sec(5))).toEqual({ status: "done", endsAt: NOW });
    expect(restTimerAt(null, NOW)).toEqual(IDLE_REST_TIMER);
  });
});

/** Exercise Slots in order, written as "id" for a single slot and "id:superset" for a Superset member. */
const slots = (...specs: string[]): SupersetMember[] =>
  specs.map((spec) => {
    const [id, supersetId] = spec.split(":");
    return { id, supersetId: supersetId ?? null };
  });

describe("Rest Timer after a Set Log", () => {
  const DEFAULT_REST = 120;

  it("starts the Exercise Slot's prescribed rest after a single slot's set", () => {
    const timer = restAfterSet(IDLE_REST_TIMER, slots("a", "b"), "a", 75, DEFAULT_REST, NOW);
    expect(timer).toEqual({ status: "running", endsAt: NOW + sec(75) });
  });

  it("uses the default rest for an Exercise without a Set Prescription", () => {
    const timer = restAfterSet(IDLE_REST_TIMER, slots("a"), "a", null, DEFAULT_REST, NOW);
    expect(timer).toEqual({ status: "running", endsAt: NOW + sec(DEFAULT_REST) });
  });

  it("restarts a running timer from the new set", () => {
    const running = startRest(30, NOW);
    expect(restAfterSet(running, slots("a"), "a", 60, DEFAULT_REST, NOW + sec(10))).toEqual({
      status: "running",
      endsAt: NOW + sec(70),
    });
  });

  it("starts only after the set of the last slot of a Superset", () => {
    const block = slots("a:s1", "b:s1", "c:s1", "d");
    expect(restAfterSet(IDLE_REST_TIMER, block, "a", 60, DEFAULT_REST, NOW)).toEqual(IDLE_REST_TIMER);
    expect(restAfterSet(IDLE_REST_TIMER, block, "b", 60, DEFAULT_REST, NOW)).toEqual(IDLE_REST_TIMER);
    expect(restAfterSet(IDLE_REST_TIMER, block, "c", 60, DEFAULT_REST, NOW)).toEqual({ status: "running", endsAt: NOW + sec(60) });
  });

  it("leaves a running timer alone after a set that does not end a Superset round", () => {
    const running = startRest(90, NOW);
    expect(restAfterSet(running, slots("a:s1", "b:s1"), "a", 60, DEFAULT_REST, NOW + sec(10))).toBe(running);
  });

  it("does not start for a prescribed rest of zero", () => {
    expect(restAfterSet(IDLE_REST_TIMER, slots("a"), "a", 0, DEFAULT_REST, NOW)).toEqual(IDLE_REST_TIMER);
  });

  it("ends a running rest when a rest of zero is due, after a single slot or a Superset's last", () => {
    const running = startRest(90, NOW);
    expect(restAfterSet(running, slots("a"), "a", 0, DEFAULT_REST, NOW)).toEqual(IDLE_REST_TIMER);
    expect(restAfterSet(running, slots("a:s1", "b:s1"), "b", 0, DEFAULT_REST, NOW)).toEqual(IDLE_REST_TIMER);
  });

  it("keeps a running rest after an earlier Superset slot whose own rest is zero", () => {
    const running = startRest(90, NOW);
    expect(restAfterSet(running, slots("a:s1", "b:s1"), "a", 0, DEFAULT_REST, NOW)).toBe(running);
  });

  it("uses the default rest after the last slot of a Superset without a Set Prescription", () => {
    const timer = restAfterSet(IDLE_REST_TIMER, slots("a:s1", "b:s1"), "b", null, DEFAULT_REST, NOW);
    expect(timer).toEqual({ status: "running", endsAt: NOW + sec(DEFAULT_REST) });
  });

  it("starts none without a Set Prescription when the default rest is zero", () => {
    expect(restAfterSet(IDLE_REST_TIMER, slots("a"), "a", null, 0, NOW)).toEqual(IDLE_REST_TIMER);
  });
});
