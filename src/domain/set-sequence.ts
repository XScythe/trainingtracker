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

/** A member of a Superset: the sets logged of it and the rows of it still to log. */
export interface RoundMember {
  id: string;
  logged: readonly RoundSet[];
  /** In its table's order; `extra` is one beside those planned or expected, which was asked for. */
  open: readonly (RoundSet & { extra?: boolean })[];
  /** The Hard Sets expected of it, each side counted, without a Set Prescription; null or absent with one. */
  expected?: number | null;
  /** Skipped: no round waits for it. */
  skipped?: boolean;
}

/** One side's Hard Sets; a Set Log without a side, from before sides were recorded, counts on both. */
const onSide = (sets: readonly RoundSet[], side: Side | null) =>
  sets.filter((set) => side === null || set.side === null || set.side === side).length;

/**
 * The rows of a member that are still to be done. An Exercise nobody planned always has one more to log than is expected of it:
 * that one is to be done only where it is the other side of a set already begun.
 */
export function setsToDo({ logged, open, expected = null, skipped = false }: RoundMember): readonly RoundSet[] {
  if (skipped) return [];
  if (expected === null) return open;
  const done = logged.filter(isHardSet);
  let hard = done.length;
  return open.filter((set) => {
    if (!isHardSet(set)) return true;
    const at = hard++;
    return set.extra === true || at < expected || (set.side !== null && onSide(done, set.side) < onSide(done, otherSide(set.side)));
  });
}

/**
 * Whether `set`, done of the Superset member `id`, is the last of its round, which a rest follows: no other member, and no other
 * side of this set, still has a set to do in that round. A member's n-th set, on each side, belongs to round n. `members` are
 * those of the Superset in order, and `set` is none of their `logged`; it may still be among the `open`. A single Exercise
 * Slot, and the one Exercise of a Superset not skipped, is in no round, and every set of it is the last. A warm-up is in no
 * round either: one ends it only on the last member, with both sides done.
 */
export function endsRound(members: readonly RoundMember[], id: string, set: RoundSet): boolean {
  const own = members.find((member) => member.id === id)!;
  const here = members.filter((member) => !member.skipped);
  if (members.length < 2 || (here.length === 1 && here[0] === own)) return true;
  const hard = isHardSet(set);
  if (!hard && here.at(-1) !== own) return false;
  const alike = (other: RoundSet) => isHardSet(other) === hard;
  const done = (member: RoundMember, side: Side | null) => onSide([...member.logged, ...(member === own ? [set] : [])].filter(alike), side);
  const round = done(own, set.side);
  // Nobody planned a row for the other side of this set where no set was expected that far: it is to be done all the same.
  const partnered = own.skipped || (own.expected ?? null) === null || set.side === null || done(own, otherSide(set.side)) >= round;
  if (!partnered) return false;
  return (hard ? members : [own]).every((member) => setsToDo(member).every((open) => !alike(open) || done(member, open.side) >= round));
}

/** A logged set as rounds tell it from the others. */
type DatedSet = RoundSet & { id: string; recordedAt: number };

/**
 * The latest Hard Set of a Superset whose round was closed by a change that logged none: one skipped, taken away, or no longer
 * waited for. Null where its round had ended already, or still has not. `before` and `after` are the members as they were and
 * are, whose `logged` are the same.
 */
export function roundClosedBy<T extends Omit<RoundMember, "logged"> & { logged: readonly DatedSet[] }>(
  before: readonly T[],
  after: readonly T[],
): { memberId: string; setLogId: string } | null {
  const [last] = before
    .flatMap((member) => member.logged.filter(isHardSet).map((log) => ({ member, log })))
    .sort((a, b) => b.log.recordedAt - a.log.recordedAt);
  if (!last) return null;
  const { id } = last.member;
  // As things stood when it was logged: it was still a row to log.
  const ended = (members: readonly T[]) =>
    endsRound(
      members.map((member) =>
        member.id === id
          ? {
              ...member,
              logged: member.logged.filter((log) => log.id !== last.log.id),
              open: [last.log, ...member.open],
            }
          : member,
      ),
      id,
      last.log,
    );
  return !ended(before) && ended(after) ? { memberId: id, setLogId: last.log.id } : null;
}

/**
 * The Set Logs of the round the Set Log `closing` is of, up to it: each member's n-th set, both sides of a unilateral one. Those
 * `asked` about with an earlier round are not asked again. A warm-up's are those of its own Exercise, and an Exercise that is in
 * no Superset has `closing` alone. `members` are all that are or were in the Superset.
 */
export function roundSets(members: readonly { logged: readonly DatedSet[] }[], closing: string, asked: ReadonlySet<string>): string[] {
  const own = members.find((member) => member.logged.some((log) => log.id === closing))!;
  const last = own.logged.find((log) => log.id === closing)!;
  if (members.length < 2) return [closing];
  const hard = isHardSet(last);
  const upTo = (logs: typeof own.logged) =>
    logs.filter((log) => isHardSet(log) === hard && log.recordedAt <= last.recordedAt).sort((a, b) => a.recordedAt - b.recordedAt);
  const round = onSide(upTo(own.logged), last.side);
  return (hard ? members : [own]).flatMap((member) => {
    const logs = upTo(member.logged);
    const each: (Side | null)[] = logs.some((log) => log.side !== null) ? ["left", "right"] : [null];
    const ids = each.flatMap((side) => logs.filter((log) => side === null || log.side === null || log.side === side)[round - 1]?.id ?? []);
    return [...new Set(ids)].filter((id) => id === closing || !asked.has(id));
  });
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
 *
 * `added` says of an Exercise that it has a set to log beside those: a member of a Superset takes its turn for it like for any
 * other, and an Exercise, or Superset, with nothing else left is come to once every set planned is logged.
 */
export function expectedExercise<T extends SequencedExercise>(
  exercises: readonly T[],
  expected: (exercise: T) => number,
  added: (exercise: T) => boolean = () => false,
): T | null {
  const hasSetsLeft = (e: T) => {
    if (e.prescription !== null) return setsDone(e) < e.prescription.sets;
    const before = expected(e);
    return before === 0 || sides(e).hard < before || midSet(e);
  };
  const blocks = slotBlocks(exercises).map((block) => (block.kind === "slot" ? [block.slot] : block.slots));
  const last = latest(exercises, () => true);
  const lastBlock = blocks.find((block) => last !== null && block.includes(last));
  const block =
    [...(lastBlock ? [lastBlock] : []), ...blocks].find((members) => members.some(hasSetsLeft)) ??
    blocks.find((members) => members.some(added));
  if (!block) return null;
  const toDo = (e: T) => hasSetsLeft(e) || added(e);
  const lastHard = latest(block, isHardSet);
  if (lastHard && midSet(lastHard) && toDo(lastHard)) return lastHard;
  const from = lastHard ? block.indexOf(lastHard) + 1 : 0;
  return [...block.slice(from), ...block.slice(0, from)].find(toDo)!;
}

/**
 * The members of a Superset that are done with the round under way, in order: those with more sets done than another that has
 * sets left, and those with none left. `toDo` says which have.
 */
export function doneThisRound<T extends SequencedExercise>(members: readonly T[], toDo: (member: T) => boolean): T[] {
  const fewest = Math.min(...members.filter(toDo).map(setsDone));
  return members.filter((member) => !toDo(member) || setsDone(member) > fewest);
}
