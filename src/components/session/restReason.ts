import type { RestReason } from "../../domain/adaptive-rest";

/** Why the rest is not the prescribed one, as the Rest Timer and the notification say it. */
export const REST_REASON_TEXT: Record<RestReason, string> = {
  "warm-up": "Shorter rest: warm-up",
  "to-failure": "Longer rest: set to failure",
  "below-range": "Longer rest: below the rep range",
  "fewer-than-last-time": "Longer rest: fewer reps than last time",
  "fewer-than-set-before": "Longer rest: reps dropped since the last set",
};
