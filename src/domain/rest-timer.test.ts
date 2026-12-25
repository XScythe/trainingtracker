import { describe, expect, it } from "vitest";
import {
  IDLE_REST_TIMER,
  REST_ADJUSTMENT_SECONDS,
  adjustRest,
  isResting,
  pauseRest,
  restAfterSet,
  restOverSeconds,
  restProgress,
  restRemainingSeconds,
  restTimerAt,
  resumeRest,
  settleRest,
  startRest as startAdaptedRest,
  storedRest,
} from "./rest-timer";
import type { SupersetMember } from "./superset";

const NOW = 1_000_000;
const sec = (n: number) => n * 1000;
const prescribed = (seconds: number) => ({ seconds, reason: null });
const startRest = (seconds: number, now: number) => startAdaptedRest(prescribed(seconds), now);
/** A timer whose rest started at `startedAt`. */
const timerOf = (status: "running" | "done", endsAt: number, startedAt = NOW) => ({ status, startedAt, endsAt, reason: null });

describe("Rest Timer state machine", () => {
  it("starts idle", () => {
    expect(IDLE_REST_TIMER).toEqual({ status: "idle" });
    expect(restRemainingSeconds(IDLE_REST_TIMER, NOW)).toBe(0);
  });

  it("runs for the rest from the moment it starts", () => {
    const timer = startRest(90, NOW);
    expect(timer).toEqual(timerOf("running", NOW + sec(90)));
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
    expect(startRest(60, NOW + sec(5))).toEqual(timerOf("running", NOW + sec(65), NOW + sec(5)));
  });

  it("adds and subtracts 15 seconds while running", () => {
    expect(REST_ADJUSTMENT_SECONDS).toBe(15);
    const timer = startRest(60, NOW);
    expect(adjustRest(timer, 15, NOW + sec(10))).toEqual(timerOf("running", NOW + sec(75)));
    const less = adjustRest(timer, -15, NOW + sec(10));
    expect(restRemainingSeconds(less, NOW + sec(10))).toBe(35);
  });

  it("never goes below zero: subtracting more than remains finishes the rest now", () => {
    const timer = startRest(60, NOW);
    const adjusted = adjustRest(timer, -15, NOW + sec(50));
    expect(adjusted).toEqual(timerOf("done", NOW + sec(50)));
    expect(restRemainingSeconds(adjusted, NOW + sec(50))).toBe(0);
    expect(restRemainingSeconds(adjusted, NOW + sec(99))).toBe(0);
  });

  it("subtracting exactly what remains finishes the rest", () => {
    expect(adjustRest(startRest(60, NOW), -15, NOW + sec(45)).status).toBe("done");
  });

  it("leaves an idle or finished timer alone when adjusted", () => {
    expect(adjustRest(IDLE_REST_TIMER, 15, NOW)).toEqual(IDLE_REST_TIMER);
    const done = timerOf("done", NOW);
    expect(adjustRest(done, 15, NOW + sec(1))).toEqual(done);
  });

  it("completes from a timestamp, not from ticks", () => {
    const timer = startRest(60, NOW);
    expect(settleRest(timer, NOW + sec(59))).toBe(timer);
    expect(settleRest(timer, NOW + sec(60))).toEqual(timerOf("done", NOW + sec(60)));
    // The app was killed for ten minutes: the next look still finds a finished rest that ended on time.
    expect(settleRest(timer, NOW + sec(600))).toEqual(timerOf("done", NOW + sec(60)));
    expect(settleRest(IDLE_REST_TIMER, NOW)).toEqual(IDLE_REST_TIMER);
  });
});

describe("a paused rest", () => {
  const paused = pauseRest(startRest(60, NOW), NOW + sec(20));

  it("holds what is left of it, however long it is paused", () => {
    expect(isResting(paused)).toBe(true);
    expect(settleRest(paused, NOW + sec(600))).toBe(paused);
    for (const at of [20, 60, 600]) {
      expect(restRemainingSeconds(paused, NOW + sec(at))).toBe(40);
      expect(restProgress(paused, NOW + sec(at))).toBeCloseTo(1 / 3);
      expect(restOverSeconds(paused, NOW + sec(at))).toBe(0);
    }
  });

  it("runs on with what was left", () => {
    const resumed = resumeRest(paused, NOW + sec(100));
    expect(resumed).toEqual(timerOf("running", NOW + sec(140)));
    expect(restRemainingSeconds(resumed, NOW + sec(100))).toBe(40);
  });

  it("is stored with the moment it was paused, and comes back paused", () => {
    const stored = storedRest(paused);
    expect(stored).toEqual({ startedAt: NOW, endsAt: NOW + sec(60), reason: null, pausedAt: NOW + sec(20) });
    expect(restTimerAt(stored, NOW + sec(600))).toEqual(paused);
  });

  it("is adjusted by what it has left, and stays paused unless that is nothing", () => {
    expect(restRemainingSeconds(adjustRest(paused, 15, NOW + sec(300)), NOW + sec(300))).toBe(55);
    expect(adjustRest(paused, -15, NOW + sec(300)).status).toBe("paused");
    expect(adjustRest(paused, -40, NOW + sec(300))).toEqual(timerOf("done", NOW + sec(300)));
  });

  it("is only ever a running rest, and only a paused one runs on", () => {
    const over = timerOf("done", NOW);
    expect(pauseRest(over, NOW + sec(1))).toBe(over);
    expect(pauseRest(IDLE_REST_TIMER, NOW)).toBe(IDLE_REST_TIMER);
    expect(pauseRest(paused, NOW + sec(50))).toBe(paused);
    expect(resumeRest(over, NOW + sec(1))).toBe(over);
    expect(isResting(over) || isResting(IDLE_REST_TIMER)).toBe(false);
  });
});

describe("Rest Timer persistence", () => {
  const rest = { startedAt: NOW, endsAt: NOW + sec(60), reason: "warm-up" as const };

  it("is stored as its rest, running or over, or nothing when idle", () => {
    expect(storedRest(IDLE_REST_TIMER)).toBeNull();
    expect(storedRest(startAdaptedRest({ seconds: 60, reason: "warm-up" }, NOW))).toEqual(rest);
    expect(storedRest({ status: "done", ...rest })).toEqual(rest);
  });

  it("comes back from the stored rest with the right remaining time and its reason", () => {
    const timer = restTimerAt(rest, NOW + sec(20));
    expect(timer).toEqual({ status: "running", ...rest });
    expect(restRemainingSeconds(timer, NOW + sec(20))).toBe(40);
  });

  it("comes back done when its end has passed, and idle when nothing was stored", () => {
    expect(restTimerAt(rest, NOW + sec(65))).toEqual({ status: "done", ...rest });
    expect(restTimerAt(null, NOW)).toEqual(IDLE_REST_TIMER);
  });
});

describe("how far the rest is", () => {
  it("goes from 0 to 1 as it runs, over the time it has after an adjustment", () => {
    const timer = startRest(60, NOW);
    expect(restProgress(timer, NOW)).toBe(0);
    expect(restProgress(timer, NOW + sec(30))).toBe(0.5);
    expect(restProgress(timer, NOW + sec(90))).toBe(1);
    expect(restProgress(timer, NOW - sec(5))).toBe(0);
    expect(restProgress(adjustRest(timer, 15, NOW + sec(30)), NOW + sec(30))).toBeCloseTo(0.4);
  });

  it("is whole once over, and nothing when idle", () => {
    expect(restProgress(timerOf("done", NOW), NOW)).toBe(1);
    expect(restProgress(timerOf("running", NOW), NOW)).toBe(1);
    expect(restProgress(IDLE_REST_TIMER, NOW)).toBe(0);
  });

  it("counts whole seconds since it was over, and none before", () => {
    const over = timerOf("done", NOW + sec(60));
    expect(restOverSeconds(over, NOW + sec(60))).toBe(0);
    expect(restOverSeconds(over, NOW + sec(83) + 999)).toBe(23);
    expect(restOverSeconds(startRest(60, NOW), NOW + sec(10))).toBe(0);
    expect(restOverSeconds(IDLE_REST_TIMER, NOW)).toBe(0);
  });
});

/** Exercise Slots in order, written as "id" for a single slot and "id:superset" for a Superset member. */
const slots = (...specs: string[]): SupersetMember[] =>
  specs.map((spec) => {
    const [id, supersetId] = spec.split(":");
    return { id, supersetId: supersetId ?? null };
  });

describe("Rest Timer after a Set Log", () => {
  it("starts the Exercise Slot's prescribed rest after a single slot's set", () => {
    const timer = restAfterSet(IDLE_REST_TIMER, slots("a", "b"), "a", prescribed(75), NOW);
    expect(timer).toEqual(timerOf("running", NOW + sec(75)));
  });

  it("restarts a running timer from the new set", () => {
    const running = startRest(30, NOW);
    expect(restAfterSet(running, slots("a"), "a", prescribed(60), NOW + sec(10))).toEqual(timerOf("running", NOW + sec(70), NOW + sec(10)));
  });

  it("starts only after the set of the last slot of a Superset", () => {
    const block = slots("a:s1", "b:s1", "c:s1", "d");
    expect(restAfterSet(IDLE_REST_TIMER, block, "a", prescribed(60), NOW)).toEqual(IDLE_REST_TIMER);
    expect(restAfterSet(IDLE_REST_TIMER, block, "b", prescribed(60), NOW)).toEqual(IDLE_REST_TIMER);
    expect(restAfterSet(IDLE_REST_TIMER, block, "c", prescribed(60), NOW)).toEqual(timerOf("running", NOW + sec(60)));
  });

  it("leaves a running timer alone after a set that does not end a Superset round", () => {
    const running = startRest(90, NOW);
    expect(restAfterSet(running, slots("a:s1", "b:s1"), "a", prescribed(60), NOW + sec(10))).toBe(running);
  });

  it("does not start for a prescribed rest of zero", () => {
    expect(restAfterSet(IDLE_REST_TIMER, slots("a"), "a", prescribed(0), NOW)).toEqual(IDLE_REST_TIMER);
  });

  it("ends a running rest when a rest of zero is due, after a single slot or a Superset's last", () => {
    const running = startRest(90, NOW);
    expect(restAfterSet(running, slots("a"), "a", prescribed(0), NOW)).toEqual(IDLE_REST_TIMER);
    expect(restAfterSet(running, slots("a:s1", "b:s1"), "b", prescribed(0), NOW)).toEqual(IDLE_REST_TIMER);
  });

  it("keeps a running rest after an earlier Superset slot whose own rest is zero", () => {
    const running = startRest(90, NOW);
    expect(restAfterSet(running, slots("a:s1", "b:s1"), "a", prescribed(0), NOW)).toBe(running);
  });
});
