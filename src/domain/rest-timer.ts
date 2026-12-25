import type { AdaptedRest, RestReason } from "./adaptive-rest";
import { restAppliesAfter, type SupersetMember } from "./superset";

/** A rest from its start to its end, in epoch milliseconds, and why it is not the prescribed one; what is stored of it. */
export interface Rest {
  startedAt: number;
  endsAt: number;
  reason: RestReason | null;
}

/**
 * The Rest Timer: the countdown between sets. It is driven by timestamps, never by counting ticks,
 * so it stays right when the app is backgrounded or killed. A rest that has ended is `done` and keeps
 * the moment it ended, until it is skipped or the next rest starts.
 */
export type RestTimer = { status: "idle" } | ({ status: "running" | "done" } & Rest);

export const IDLE_REST_TIMER: RestTimer = { status: "idle" };

/** How much the user adds to or subtracts from a running rest with one press. */
export const REST_ADJUSTMENT_SECONDS = 15;

/** How long before the end of a rest a short vibration says to get ready. */
export const REST_WARNING_SECONDS = 10;

/** A rest of `seconds` from `now` (epoch milliseconds); a rest of zero does not start. */
export function startRest({ seconds, reason }: AdaptedRest, now: number): RestTimer {
  return seconds > 0 ? { status: "running", startedAt: now, endsAt: now + seconds * 1000, reason } : IDLE_REST_TIMER;
}

/** Moves a running rest's end by `deltaSeconds`; subtracting more than remains finishes it now. Other timers are unchanged. */
export function adjustRest(timer: RestTimer, deltaSeconds: number, now: number): RestTimer {
  if (timer.status !== "running") return timer;
  const endsAt = timer.endsAt + deltaSeconds * 1000;
  return endsAt > now ? { ...timer, endsAt } : { ...timer, status: "done", endsAt: now };
}

/** A running rest whose end has come is done, with the moment it ended. */
export function settleRest(timer: RestTimer, now: number): RestTimer {
  return timer.status === "running" && now >= timer.endsAt ? { ...timer, status: "done" } : timer;
}

/** Whole seconds left, rounded up so 0 only when the rest is over. */
export function restRemainingSeconds(timer: RestTimer, now: number): number {
  return timer.status === "running" ? Math.max(0, Math.ceil((timer.endsAt - now) / 1000)) : 0;
}

/** Whole seconds since the rest was over; 0 while it runs. */
export function restOverSeconds(timer: RestTimer, now: number): number {
  return timer.status === "done" ? Math.max(0, Math.floor((now - timer.endsAt) / 1000)) : 0;
}

/** How much of the rest has passed, from 0 to 1. */
export function restProgress(timer: RestTimer, now: number): number {
  if (timer.status !== "running") return timer.status === "done" ? 1 : 0;
  const { startedAt, endsAt } = timer;
  return endsAt > startedAt ? Math.min(1, Math.max(0, (now - startedAt) / (endsAt - startedAt))) : 1;
}

/** What to store for a timer; null when idle. */
export function storedRest(timer: RestTimer): Rest | null {
  return timer.status === "idle" ? null : { startedAt: timer.startedAt, endsAt: timer.endsAt, reason: timer.reason };
}

/** The timer a stored rest makes at `now`. */
export function restTimerAt(rest: Rest | null, now: number): RestTimer {
  return rest === null ? IDLE_REST_TIMER : settleRest({ status: "running", ...rest }, now);
}

/**
 * The timer after a Set Log of `slotId`: a new rest after a single slot or the last slot of a Superset. After any other slot of a
 * Superset the timer is unchanged.
 */
export function restAfterSet(
  timer: RestTimer,
  slots: readonly SupersetMember[],
  slotId: string,
  rest: AdaptedRest,
  now: number,
): RestTimer {
  return restAppliesAfter(slots, slotId) ? startRest(rest, now) : timer;
}
