import { isHardSet } from "./progression";
import type { Side, SetLogInput } from "./set-log";
import { slotBlocks, type SupersetMember } from "./superset";

/** The facts of a Session Exercise that say which set comes next; a data-layer Session Exercise fits. */
export interface SequencedExercise extends SupersetMember {
  unilateral: boolean;
  /** Null for an Exercise added freestyle: as many Hard Sets as last time are then its sets, and any number without a last time. */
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
 * Prescription leaves, or, without one, as many Hard Sets as it had `lastTime`, and never none. Sets added by hand are
 * the set table's, beside these.
 * A unilateral Exercise's sets take turns, starting on the side after the one of its latest Set Log.
 */
export function openSets(exercise: SequencedExercise, lastTime: number): (Side | null)[] {
  const { hard, left, right } = sides(exercise);
  const planned = exercise.prescription?.sets;
  if (!exercise.unilateral) {
    const count = planned === undefined ? Math.max(1, lastTime - hard) : Math.max(0, planned - hard);
    return Array.from({ length: count }, () => null);
  }
  // The latest recorded, not the last in the list, which is in the set table's order.
  const last = exercise.setLogs
    .filter((l) => l.side !== null)
    .sort((a, b) => a.recordedAt - b.recordedAt)
    .at(-1)?.side;
  let side: Side = last ? otherSide(last) : "left";
  // Without a Set Prescription `lastTime` counts single sides, as its Set Logs do.
  const unsided = hard - left - right;
  const remaining =
    planned === undefined
      ? { left: Infinity, right: Infinity }
      : { left: Math.max(0, planned - unsided - left), right: Math.max(0, planned - unsided - right) };
  const count = planned === undefined ? Math.max(1, lastTime - hard) : remaining.left + remaining.right;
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
 * Prescription is done, and as many sets as `lastTime` of an Exercise without one. It reads only what has been recorded, so a resumed Session expects the same:
 *
 * - the Exercise, or Superset, of the last Set Log, while it has Hard Sets left; else the first that has any;
 * - in it, the other side of a unilateral Exercise's set just started;
 * - else the member after the one of its last Hard Set, going round, so that a Superset alternates.
 */
export function expectedExercise<T extends SequencedExercise>(exercises: readonly T[], lastTime: (exercise: T) => number): T | null {
  const hasSetsLeft = (e: T) => {
    if (e.prescription !== null) return setsDone(e) < e.prescription.sets;
    const before = lastTime(e);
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
