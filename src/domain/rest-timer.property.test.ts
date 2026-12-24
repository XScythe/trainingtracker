import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { adjustRest, restRemainingSeconds, restTimerAt, settleRest, startRest as startAdaptedRest, storedRest } from "./rest-timer";

const startRest = (seconds: number, now: number) => startAdaptedRest({ seconds, reason: null }, now);
const moment = fc.integer({ min: 1_600_000_000_000, max: 1_900_000_000_000 });
const seconds = fc.integer({ min: 0, max: 900 });
const elapsedMs = fc.integer({ min: 0, max: 1_000_000 });

describe("the Rest Timer, for every rest and moment", () => {
  it("starts with the whole rest left, and never counts back up as time passes", () => {
    fc.assert(
      fc.property(moment, seconds, elapsedMs, elapsedMs, (now, rest, sooner, more) => {
        const timer = startRest(rest, now);
        expect(restRemainingSeconds(timer, now)).toBe(rest);
        expect(restRemainingSeconds(timer, now + sooner + more)).toBeLessThanOrEqual(restRemainingSeconds(timer, now + sooner));
        expect(restRemainingSeconds(timer, now + sooner) === 0).toBe(settleRest(timer, now + sooner).status !== "running");
      }),
    );
  });

  it("is the same timer after storing its end and reading it back, as after the app was killed", () => {
    fc.assert(
      fc.property(moment, seconds, elapsedMs, fc.integer({ min: -900, max: 900 }), elapsedMs, (now, rest, until, delta, away) => {
        const adjusted = adjustRest(startRest(rest, now), delta, now + until);
        const later = now + until + away;
        expect(restTimerAt(storedRest(adjusted), later)).toEqual(settleRest(adjusted, later));
      }),
    );
  });

  it("never ends an adjusted rest in the past", () => {
    fc.assert(
      fc.property(moment, seconds, elapsedMs, fc.integer({ min: -900, max: 900 }), (now, rest, until, delta) => {
        const pressedAt = now + until;
        const running = settleRest(startRest(rest, now), pressedAt);
        fc.pre(running.status === "running");
        expect(storedRest(adjustRest(running, delta, pressedAt))!.endsAt).toBeGreaterThanOrEqual(pressedAt);
      }),
    );
  });
});
