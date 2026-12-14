import { restAppliesAfter, type SupersetMember } from "./superset";

/**
 * The Rest Timer: the countdown between sets. It is driven by timestamps, never by counting ticks,
 * so it stays right when the app is backgrounded or killed. A rest that has ended is `done` and keeps
 * the moment it ended, until it is skipped or the next rest starts.
 */
export type RestTimer = { status: "idle" } | { status: "running"; endsAt: number } | { status: "done"; endsAt: number };

export const IDLE_REST_TIMER: RestTimer = { status: "idle" };

/** How much the user adds to or subtracts from a running rest with one press. */
export const REST_ADJUSTMENT_SECONDS = 15;

/** A rest of `seconds` from `now` (epoch milliseconds); a rest of zero does not start. */
export function startRest(seconds: number, now: number): RestTimer {
  return seconds > 0 ? { status: "running", endsAt: now + seconds * 1000 } : IDLE_REST_TIMER;
}

/** Moves a running rest's end by `deltaSeconds`; subtracting more than remains finishes it now. Other timers are unchanged. */
export function adjustRest(timer: RestTimer, deltaSeconds: number, now: number): RestTimer {
  if (timer.status !== "running") return timer;
  const endsAt = timer.endsAt + deltaSeconds * 1000;
  return endsAt > now ? { status: "running", endsAt } : { status: "done", endsAt: now };
}

export function skipRest(_timer: RestTimer): RestTimer {
  return IDLE_REST_TIMER;
}

/** A running rest whose end has come is done, with the moment it ended. */
export function settleRest(timer: RestTimer, now: number): RestTimer {
  // Stryker disable next-line ConditionalExpression: settling an idle or done timer gives an equal one
  return timer.status === "running" && now >= timer.endsAt ? { status: "done", endsAt: timer.endsAt } : timer;
}

/** Whole seconds left, rounded up so 0 only when the rest is over. */
export function restRemainingSeconds(timer: RestTimer, now: number): number {
  return timer.status === "running" ? Math.max(0, Math.ceil((timer.endsAt - now) / 1000)) : 0;
}

/** The moment to store for a timer: when its rest ends, or null when idle. */
export function restEndsAt(timer: RestTimer): number | null {
  return timer.status === "idle" ? null : timer.endsAt;
}

/** The timer a stored end moment makes at `now`. */
export function restTimerAt(endsAt: number | null, now: number): RestTimer {
  return endsAt === null ? IDLE_REST_TIMER : settleRest({ status: "running", endsAt }, now);
}

/**
 * The timer after a Set Log of `slotId`: a new rest of the Set Prescription's `restSeconds` (the
 * default for an Exercise without one) after a single slot or the last slot of a Superset. After any
 * other slot of a Superset the timer is unchanged.
 */
export function restAfterSet(
  timer: RestTimer,
  slots: readonly SupersetMember[],
  slotId: string,
  restSeconds: number | null,
  defaultRestSeconds: number,
  now: number,
): RestTimer {
  return restAppliesAfter(slots, slotId) ? startRest(restSeconds ?? defaultRestSeconds, now) : timer;
}
