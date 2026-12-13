import { isHardSet } from "./progression";
import type { SetLogInput } from "./set-log";
import { slotBlocks, type SupersetMember } from "./superset";

/** The facts of a Session Exercise that say which set comes next; a data-layer Session Exercise fits. */
export interface SequencedExercise extends SupersetMember {
  unilateral: boolean;
  /** Null for an Exercise added freestyle, which has no number of sets to finish. */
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

const hasSetsLeft = (e: SequencedExercise) => e.prescription === null || setsDone(e) < e.prescription.sets;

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
 * Prescription is done. It reads only what has been recorded, so a resumed Session expects the same:
 *
 * - the Exercise, or Superset, of the last Set Log, while it has Hard Sets left; else the first that has any;
 * - in it, the other side of a unilateral Exercise's set just started;
 * - else the member after the one of its last Hard Set, going round, so that a Superset alternates.
 */
export function expectedExercise<T extends SequencedExercise>(exercises: readonly T[]): T | null {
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
