import type { LoadType } from "./exercise-enrichment";
import type { Citation } from "./goal-profile-targets";
import { isHardSet, isSameKind } from "./progression";
import type { SetLogInput } from "./set-log";
import type { SetPrescription } from "./set-prescription";

/**
 * How the Rest Timer departs from the prescribed rest. That the next set suffers from too short a rest, more so after a harder
 * set, is what de Salles 2009 reviews; Singer 2024 finds nothing gained for muscle growth beyond 90 seconds and a loss at 60 or
 * less, which is why a rest after a Hard Set is only ever lengthened. How much longer, and what counts as fewer reps, is editorial.
 */
export const ADAPTIVE_REST_RULES = {
  /** A rest is a whole number of these seconds, as the buttons that adjust it step. */
  stepSeconds: 15,
  /** The part of the prescribed rest that follows a warm-up. */
  warmUpPart: 0.5,
  /** The part of the prescribed rest added for each sign of a set that took more than planned, and the most added. */
  addedPart: 0.25,
  mostAddedPart: 0.5,
  /** Below this a warm-up's rest is not cut, and above it no rest is lengthened. */
  shortestSeconds: 30,
  longestSeconds: 300,
  /** The reps lost at the same load that count as a drop: against last time's set, and against the set before in this Session. */
  repsLostSinceLastTime: 2,
  repsLostSinceSetBefore: 3,
  citations: [
    {
      source: "de Salles 2009",
      reference: "de Salles BF et al. Rest interval between sets in strength training. Sports Med 39(9):765-777.",
    },
    {
      source: "Singer 2024",
      reference:
        "Singer A et al. Give it a rest: a systematic review with Bayesian meta-analysis on the effect of inter-set rest interval duration on muscle hypertrophy. Front Sports Act Living 6:1429789.",
    },
  ] satisfies Citation[],
  note: "editorial",
};

/** Why a rest is not the prescribed one; the strongest sign when there are more. */
export type RestReason = "warm-up" | "to-failure" | "below-range" | "fewer-than-last-time" | "fewer-than-set-before";

/** A set with the Load Type it was done as, which says what its load means. */
type DoneSet = SetLogInput & { loadType: LoadType };

export interface AdaptiveRestInput {
  /** The rest the Set Prescription, or the default rest, gives. */
  baseSeconds: number;
  /** The set just logged. */
  set: DoneSet;
  /** The Set Prescription; null for an Exercise added freestyle. */
  prescription: SetPrescription | null;
  /** Last Session's Hard Set at the same position; null for none. */
  lastTime: DoneSet | null;
  /** The Hard Set before this one in the Session, of the same Exercise and side; null for none. */
  setBefore: DoneSet | null;
}

export interface AdaptedRest {
  seconds: number;
  reason: RestReason | null;
}

/** The reps `now` is short of `before`, when both were done alike at the same load. */
const repsLost = (now: DoneSet, before: DoneSet | null) =>
  before !== null && now.measure === "reps" && isSameKind(before, now) && before.loadKg === now.loadKg ? before.amount - now.amount : 0;

/**
 * The rest after a set. A warm-up needs less than the prescribed rest. A Hard Set that went to failure when the plan kept reps in
 * reserve, or lost reps, needs more for the next one to be worth doing. Any other gets the rest as prescribed; so does a rest
 * of zero, which is a choice not to rest.
 */
export function adaptRest({ baseSeconds, set, prescription, lastTime, setBefore }: AdaptiveRestInput): AdaptedRest {
  const rules = ADAPTIVE_REST_RULES;
  const stepped = (seconds: number) => Math.round(seconds / rules.stepSeconds) * rules.stepSeconds;
  const asPrescribed: AdaptedRest = { seconds: baseSeconds, reason: null };
  if (baseSeconds <= 0) return asPrescribed;

  if (!isHardSet(set)) {
    const seconds = Math.max(rules.shortestSeconds, stepped(baseSeconds * rules.warmUpPart));
    return seconds < baseSeconds ? { seconds, reason: "warm-up" } : asPrescribed;
  }

  const reasons: RestReason[] = [];
  // A plan that asks for failure already prescribes the rest it takes.
  if (prescription?.rir !== 0 && (set.setType === "failure" || set.rir === 0)) reasons.push("to-failure");
  if (prescription && set.setType !== "drop" && prescription.measure === set.measure && set.amount < prescription.min) {
    reasons.push("below-range");
  }
  if (repsLost(set, lastTime) >= rules.repsLostSinceLastTime) reasons.push("fewer-than-last-time");
  else if (repsLost(set, setBefore) >= rules.repsLostSinceSetBefore) reasons.push("fewer-than-set-before");
  const [reason] = reasons;
  if (reason === undefined) return asPrescribed;

  const part = Math.min(rules.mostAddedPart, reasons.length * rules.addedPart);
  const longer = Math.max(baseSeconds + rules.stepSeconds, stepped(baseSeconds * (1 + part)));
  const seconds = Math.max(baseSeconds, Math.min(rules.longestSeconds, longer));
  return seconds > baseSeconds ? { seconds, reason } : asPrescribed;
}
