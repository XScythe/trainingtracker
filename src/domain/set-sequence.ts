import { isHardSet } from "./progression";
import type { Side, SetLogInput } from "./set-log";
import { slotBlocks, type SupersetMember } from "./superset";

/** The facts of a Session Exercise that say which set comes next; a data-layer Session Exercise fits. */
export interface SequencedExercise extends SupersetMember {
  unilateral: boolean;
  /** Null for an Exercise added freestyle: how many Hard Sets are expected of it is then said beside it. */
  prescription: { sets: number } | null;
  setLogs: readonly (Pick<SetLogInput, "setType" | "side"> & { recordedAt: number })[];
}

/** Hard Sets on each side; both 0 for an Exercise that is not unilateral. */
function sides({ unilateral, setLogs }: SequencedExercise) {
  const hard = setLogs.filter(isHardSet);
  const on = (side: "left" | "right") => (unilateral ? hard.filter((l) => l.side === side).length : 0);
  return { hard: hard.length, left: on("left"), right: on("right") };
}

/**
 * Prescribed sets performed. A unilateral Exercise's set is both sides; its Set Logs without a side, from before sides
 * were recorded, count as a set each.
 */
function setsDone(exercise: SequencedExercise): number {
  const { hard, left, right } = sides(exercise);
  return hard - left - right + Math.min(left, right);
}

export const otherSide = (side: Side): Side => (side === "left" ? "right" : "left");

/**
 * The sets a Session Exercise still has to log, in order, each by its side (null when it is not unilateral): what its Set
 * Prescription leaves, or, without one, what is left of the Hard Sets `expected`, and never none. Sets added by hand are
 * the set table's, beside these.
 * A unilateral Exercise's sets take turns, starting on the side after the one of its latest Set Log.
 */
export function openSets(exercise: SequencedExercise, expected: number): (Side | null)[] {
  const { hard, left, right } = sides(exercise);
  const planned = exercise.prescription?.sets;
  if (!exercise.unilateral) {
    const count = planned === undefined ? Math.max(1, expected - hard) : Math.max(0, planned - hard);
    return Array.from({ length: count }, () => null);
  }
  // The latest recorded, not the last in the list, which is in the set table's order.
  const last = exercise.setLogs
    .filter((l) => l.side !== null)
    .sort((a, b) => a.recordedAt - b.recordedAt)
    .at(-1)?.side;
  let side: Side = last ? otherSide(last) : "left";
  // Without a Set Prescription `expected` counts single sides, as its Set Logs do.
  const unsided = hard - left - right;
  const remaining =
    planned === undefined
      ? { left: Infinity, right: Infinity }
      : { left: Math.max(0, planned - unsided - left), right: Math.max(0, planned - unsided - right) };
  const count = planned === undefined ? Math.max(1, expected - hard) : remaining.left + remaining.right;
  const open: Side[] = [];
  while (open.length < count) {
    // Once one side is done, what is left is all on the other.
    const next = remaining[side] === 0 && remaining[otherSide(side)] > 0 ? otherSide(side) : side;
    open.push(next);
    remaining[next] -= 1;
    side = otherSide(next);
  }
  return open;
}

/** A set, logged or still to log, as far as rounds go. */
type RoundSet = Pick<SetLogInput, "setType" | "side">;

/** A member of a Superset: the sets logged of it and those still to log. */
export interface RoundMember {
  id: string;
  logged: readonly RoundSet[];
  open: readonly RoundSet[];
}

/**
 * Whether `set`, done of the Superset member `id`, is the last of its round, which a rest follows: no other member, and no other
 * side of this set, still has a set to do in that round. A member's n-th set, on each side, belongs to round n. `members` are
 * those of the Superset in order, and `set` is none of their `logged`; it may still be among the `open`. A single Exercise
 * Slot is in no round, and every set of it is the last. A warm-up is in no round either: one ends it only on the last member,
 * with both sides done.
 */
export function endsRound(members: readonly RoundMember[], id: string, set: RoundSet): boolean {
  if (members.length < 2) return true;
  const own = members.find((member) => member.id === id)!;
  const hard = isHardSet(set);
  if (!hard && members.at(-1) !== own) return false;
  const alike = (other: RoundSet) => isHardSet(other) === hard;
  // A Set Log without a side, from before sides were recorded, counts on both.
  const done = (member: RoundMember, side: Side | null) =>
    [...member.logged, ...(member === own ? [set] : [])].filter(
      (log) => alike(log) && (side === null || log.side === null || log.side === side),
    ).length;
  const round = done(own, set.side);
  return (hard ? members : [own]).every((member) => member.open.every((open) => !alike(open) || done(member, open.side) >= round));
}

/** One side of a set done and the other not. */
const midSet = (e: SequencedExercise) => {
  const { left, right } = sides(e);
  return left !== right;
};

/** The Exercise of the latest Set Log that `counts`, the later in order when two share the millisecond; null with none. */
function latest<T extends SequencedExercise>(exercises: readonly T[], counts: (log: T["setLogs"][number]) => boolean): T | null {
  let found: { exercise: T; at: number } | null = null;
  for (const exercise of exercises) {
    for (const log of exercise.setLogs) {
      if (counts(log) && (found === null || log.recordedAt >= found.at)) found = { exercise, at: log.recordedAt };
    }
  }
  return found?.exercise ?? null;
}

/**
 * The Exercise the next set of a Session is expected on, of its active Exercises in order; null when every Set
 * Prescription is done, and as many sets as `expected` of an Exercise without one. It reads only what has been recorded, so a resumed Session expects the same:
 *
 * - the Exercise, or Superset, of the last Set Log, while it has Hard Sets left; else the first that has any;
 * - in it, the other side of a unilateral Exercise's set just started;
 * - else the member after the one of its last Hard Set, going round, so that a Superset alternates.
 */
export function expectedExercise<T extends SequencedExercise>(exercises: readonly T[], expected: (exercise: T) => number): T | null {
  const hasSetsLeft = (e: T) => {
    if (e.prescription !== null) return setsDone(e) < e.prescription.sets;
    const before = expected(e);
    return before === 0 || sides(e).hard < before || midSet(e);
  };
  const blocks = slotBlocks(exercises).map((block) => (block.kind === "slot" ? [block.slot] : block.slots));
  const last = latest(exercises, () => true);
  const lastBlock = blocks.find((block) => last !== null && block.includes(last));
  const block = [...(lastBlock ? [lastBlock] : []), ...blocks].find((members) => members.some(hasSetsLeft));
  if (!block) return null;
  const lastHard = latest(block, isHardSet);
  if (lastHard && midSet(lastHard) && hasSetsLeft(lastHard)) return lastHard;
  const from = lastHard ? block.indexOf(lastHard) + 1 : 0;
  return [...block.slice(from), ...block.slice(0, from)].find(hasSetsLeft)!;
}
