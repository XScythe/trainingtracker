import { measured, type Measured, type SetPrescription } from "./set-prescription";
import { slotBlocks, type SupersetMember } from "./superset";

/**
 * How long a Session takes, from its sets. The figures are editorial: 4 s is a repetition at the slow end of what the ACSM's 2009 position stand on
 * progression models calls a moderate velocity (1 to 2 s each way), and a minute is for walking over, loading and setting up.
 */
const SECONDS_PER_REP = 4;
const SECONDS_PER_KM = 360;
const SETUP_SECONDS = 60;

/** The lengths a Session can be expected to take, in minutes. */
export const LENGTH_CHOICES = [20, 30, 45, 60, 75, 90, 105, 120] as const;

const LONGEST_MINUTES = 600;
export const isExpectedMinutes = (minutes: number) => Number.isInteger(minutes) && minutes >= 1 && minutes <= LONGEST_MINUTES;

type Range = Pick<SetPrescription, "measure" | "min" | "max">;

/** What one set, of one side, takes: the middle of its range. */
export function setSeconds({ measure, min, max }: Range): number {
  const amount = (min + max) / 2;
  if (measure === "seconds") return amount;
  return amount * (measure === "km" ? SECONDS_PER_KM : SECONDS_PER_REP);
}

/** A set under way for less than this may well still be going, however short it is. */
export const LEAST_BEFORE_PROBABLY_DONE_SECONDS = 90;

/** What each rep adds to that time beyond it, for a set judged by the reps it reads: twice what a rep should take. */
export const PROBABLY_DONE_SECONDS_PER_REP = 2 * SECONDS_PER_REP;

/**
 * How long a set is under way before it is probably done and was not logged: twice what it should take, and 90 s at least. It is
 * judged by its Set Prescription, and without one by the `amount` it reads.
 */
export function probablyDoneSeconds(prescription: Range | null, { measure, amount }: Measured<"amount">): number {
  // A field left blank reads as no number, which takes no time.
  const takes = setSeconds(prescription ?? measured(measure, { min: amount, max: amount })) || 0;
  return Math.max(LEAST_BEFORE_PROBABLY_DONE_SECONDS, Math.ceil(2 * takes));
}

/** An Exercise as it takes time: its sets in all, counting each side, and those still to do. */
export interface TimedExercise extends SupersetMember {
  sets: number;
  left: number;
  setSeconds: number;
  restSeconds: number;
  unilateral: boolean;
}

/**
 * The rounds of a Superset still to end in which the members have their last `count` sets , done in turn: those before them are
 * done. Both sides of a unilateral Exercise are done in one. */
function roundsOf(block: readonly TimedExercise[], count: (exercise: TimedExercise) => number): number {
  const rounds = new Set<number>();
  for (const exercise of block) {
    const sides = exercise.unilateral ? 2 : 1;
    for (let set = exercise.sets - count(exercise); set < exercise.sets; set++) rounds.add(Math.floor(set / sides));
  }
  return rounds.size;
}

/** What `count` sets of each Exercise take: the sets, the rest after each round, and setting up what was not begun. */
function secondsOf(exercises: readonly TimedExercise[], count: (exercise: TimedExercise) => number): number {
  const blocks = slotBlocks(exercises).map((block) => (block.kind === "slot" ? [block.slot] : block.slots));
  let lastRest = 0;
  let total = 0;
  for (const block of blocks) {
    // By itself an Exercise rests after each set, each side's too; a Superset rests after each round.
    const rounds = block.length === 1 ? count(block[0]!) : roundsOf(block, count);
    const sets = block.reduce((sum, e) => sum + count(e) * e.setSeconds, 0);
    if (block.every((e) => count(e) === 0)) continue;
    const setups = block.filter((e) => count(e) === e.sets).length;
    lastRest = block.at(-1)!.restSeconds;
    total += sets + rounds * lastRest + setups * SETUP_SECONDS;
  }
  // Nothing follows the last set to rest for.
  return total - lastRest;
}

export const estimateSeconds = (exercises: readonly TimedExercise[]) => secondsOf(exercises, (e) => e.sets);
/** What the Exercise Slots of a Workout Template take; each side of a unilateral Exercise is a set of its own. */
export const slotsSeconds = (
  slots: readonly (SupersetMember & Range & Pick<SetPrescription, "sets" | "restSeconds"> & { exerciseId: string })[],
  isUnilateral: (exerciseId: string) => boolean,
) =>
  estimateSeconds(
    slots.map(({ id, supersetId, restSeconds, exerciseId, ...slot }) => {
      const unilateral = isUnilateral(exerciseId);
      const sets = slot.sets * (unilateral ? 2 : 1);
      return { id, supersetId, unilateral, sets, left: sets, setSeconds: setSeconds(slot), restSeconds };
    }),
  );
export const estimateLeftSeconds = (exercises: readonly TimedExercise[]) => secondsOf(exercises, (e) => e.left);

/** What a live Session's time is judged by. */
export interface SessionLength {
  /** The length chosen for it; null to go by the estimate. */
  expectedMinutes: number | null;
  /** The estimates of all its sets and of those left. */
  allSeconds: number;
  leftSeconds: number;
  /** Whether its sets were planned from the start: one built as it goes can grow, so few sets left say nothing. */
  planned: boolean;
  /** Whether a set has been logged: before that there is no pace. */
  begun: boolean;
}

export type Pace = "on-pace" | "long" | "quick";

export interface SessionTime {
  /** How long it should take; null where nobody said and nothing was planned. */
  expectedSeconds: number | null;
  /** How long it will have taken by the last set. */
  projectedSeconds: number;
  /** Null while there is nothing to judge. */
  pace: Pace | null;
}

/** How far off a Session may end and still be on pace: five minutes, or a tenth of a longer one. */
const toleranceOf = (expectedSeconds: number) => Math.max(300, expectedSeconds * 0.1);

/**
 * Whether the Session will end when expected. The sets left are expected to take their share of the length chosen, so a user who is
 * always slower than the estimate chooses a longer length once and is then judged by it. A Session built as it goes is only ever
 * long: it is done when the user says so.
 */
export function sessionTime(length: SessionLength, elapsedSeconds: number): SessionTime {
  const { expectedMinutes, allSeconds, leftSeconds, planned, begun } = length;
  const chosen = expectedMinutes === null ? null : expectedMinutes * 60;
  const expectedSeconds = chosen ?? (planned && allSeconds > 0 ? allSeconds : null);
  const share = planned && chosen !== null && allSeconds > 0 ? chosen / allSeconds : 1;
  const projectedSeconds = elapsedSeconds + leftSeconds * share;
  if (expectedSeconds === null || !begun) return { expectedSeconds, projectedSeconds, pace: null };
  const off = projectedSeconds - expectedSeconds;
  const pace = off > toleranceOf(expectedSeconds) ? "long" : planned && -off > toleranceOf(expectedSeconds) ? "quick" : "on-pace";
  return { expectedSeconds, projectedSeconds, pace };
}

/** An estimate as it is shown: to five minutes, as it is no better than that. */
export const roughSeconds = (seconds: number) => Math.max(1, Math.round(seconds / 300)) * 300;
