/**
 * Supersets: two or more adjacent Exercise Slots of a Workout Template performed back to back; the
 * Rest Timer starts after the last set of each round (`endsRound`). A slot belongs to a Superset by sharing its `supersetId`
 * with its neighbours; a slot alone with its `supersetId` counts as a single slot.
 */
export interface SupersetMember {
  id: string;
  supersetId: string | null;
}

/** One unit of a Workout Template's order: a single Exercise Slot or a whole Superset. */
export type SlotBlock<T extends SupersetMember> = { kind: "slot"; slot: T } | { kind: "superset"; supersetId: string; slots: [T, ...T[]] };

/** Which Superset each Exercise Slot is in, by slot id; null for a single slot. */
export type SupersetAssignment = Map<string, string | null>;

/** Maximal runs of adjacent slots sharing a non-null Superset id, and single slots, in order; none is empty. */
function runs<T extends SupersetMember>(slots: readonly T[]): [T, ...T[]][] {
  const result: [T, ...T[]][] = [];
  for (const slot of slots) {
    const last = result.at(-1);
    if (last && slot.supersetId !== null && last[0].supersetId === slot.supersetId) last.push(slot);
    else result.push([slot]);
  }
  return result;
}

/** A Workout Template's Exercise Slots, in order, as blocks: each single slot, or each Superset of two or more. */
export function slotBlocks<T extends SupersetMember>(slots: readonly T[]): SlotBlock<T>[] {
  return runs(slots).map((run) => {
    const [first] = run;
    return run.length > 1 &&
      // Stryker disable next-line ConditionalExpression: slots run together only when they share a Superset id
      first.supersetId !== null
      ? { kind: "superset", supersetId: first.supersetId, slots: run }
      : { kind: "slot", slot: first };
  });
}

const blockSlots = <T extends SupersetMember>(block: SlotBlock<T>): T[] => (block.kind === "slot" ? [block.slot] : block.slots);

function blockOf<T extends SupersetMember>(blocks: SlotBlock<T>[], slotId: string): { index: number; block: SlotBlock<T> } {
  const index = blocks.findIndex((b) => blockSlots(b).some((s) => s.id === slotId));
  const block = blocks[index];
  if (block === undefined) throw new RangeError(`no Exercise Slot ${slotId} in the Workout Template`);
  return { index, block };
}

/**
 * Whether this slot's Set Prescription says the rest: that of a single slot, or of the last slot of a Superset, whose rest
 * follows each of its rounds.
 */
export function restAppliesAfter(slots: readonly SupersetMember[], slotId: string): boolean {
  // Stryker disable next-line OptionalChaining: a block has at least one slot
  return blockSlots(blockOf(slotBlocks(slots), slotId).block).at(-1)?.id === slotId;
}

/** The Exercises of a Session that are or were in the Superset of `id`, itself among them: those skipped and swapped out too. */
export function everInSuperset<T extends SupersetMember>(exercises: readonly T[], id: string): T[] {
  const own = exercises.find((e) => e.id === id)!;
  return own.supersetId === null ? [own] : exercises.filter((e) => e.supersetId === own.supersetId);
}

/**
 * The Session Exercise whose Set Prescription gives the rest after a set of `id`: the last of its Superset, which the Workout
 * Template asks the rest of, also once it is skipped. A single Exercise gives its own.
 */
export function restSource<T extends SupersetMember & { status: "active" | "skipped" | "swapped" }>(
  exercises: readonly T[],
  id: string,
): T {
  // One swapped out has handed its place to another.
  return everInSuperset(exercises, id).findLast((e) => e.status !== "swapped") ?? exercises.find((e) => e.id === id)!;
}

/**
 * The Superset each slot ends up in after an edit: a Superset left with one slot dissolves, and a
 * Superset split into separate runs keeps its id on the first run while each later run gets `newId()`.
 */
export function normalizeSupersets(slots: readonly SupersetMember[], newId: () => string): SupersetAssignment {
  const assignment: SupersetAssignment = new Map();
  const seen = new Set<string>();
  for (const run of runs(slots)) {
    let supersetId = run.length > 1 ? run[0].supersetId : null;
    if (supersetId !== null) {
      if (seen.has(supersetId)) supersetId = newId();
      seen.add(supersetId);
    }
    for (const slot of run) assignment.set(slot.id, supersetId);
  }
  return assignment;
}

/** Why these Exercise Slots cannot be grouped into a Superset; null when they can. */
export function supersetGroupProblem(slots: readonly SupersetMember[], slotIds: readonly string[]): string | null {
  const selected = new Set(slotIds);
  if (selected.size !== slotIds.length) return "An Exercise Slot is selected twice.";
  if (selected.size < 2) return "Select two or more Exercise Slots to group them into a Superset.";
  const positions = slots.flatMap((s, i) => (selected.has(s.id) ? [i] : []));
  if (positions.length !== selected.size) return "Every Exercise Slot of a Superset must be in the Workout Template.";
  const [first] = positions;
  const last = positions.at(-1);
  if (
    first === undefined ||
    // Stryker disable next-line ConditionalExpression: two or more slots were found, so a last one exists
    last === undefined ||
    last - first !== positions.length - 1
  ) {
    return "A Superset's Exercise Slots must be next to each other.";
  }
  return null;
}

/**
 * Groups two or more adjacent Exercise Slots into a new Superset with id `newId()`. The slots leave
 * the Supersets they were in; what remains of those is normalized.
 */
export function groupSuperset(slots: readonly SupersetMember[], slotIds: readonly string[], newId: () => string): SupersetAssignment {
  const problem = supersetGroupProblem(slots, slotIds);
  if (problem) throw new RangeError(problem);
  const selected = new Set(slotIds);
  const supersetId = newId();
  return normalizeSupersets(
    slots.map((s) => (selected.has(s.id) ? { id: s.id, supersetId } : s)),
    newId,
  );
}

/**
 * Has `otherId` done back to back with `slotId`: it moves right behind it, into its Superset or a new one with id `newId()`. It
 * leaves the Superset it was in, and what remains of that is normalized. Returns the order and each one's Superset.
 */
export function joinSuperset(
  slots: readonly SupersetMember[],
  slotId: string,
  otherId: string,
  newId: () => string,
): { order: string[]; assignment: SupersetAssignment } {
  const blocks = slotBlocks(slots);
  const { block } = blockOf(blocks, slotId);
  const { block: from } = blockOf(blocks, otherId);
  if (block === from || slotId === otherId) throw new RangeError("They are one Superset already.");
  const members = blockSlots(block);
  const supersetId = block.kind === "superset" ? block.supersetId : newId();
  const other = { id: otherId, supersetId };
  const ordered = slots.flatMap((slot): SupersetMember[] => {
    if (slot.id === otherId) return [];
    if (!members.includes(slot)) return [slot];
    const member = { id: slot.id, supersetId };
    return slot === members.at(-1) ? [member, other] : [member];
  });
  return { order: ordered.map(({ id }) => id), assignment: normalizeSupersets(ordered, newId) };
}

/** The slot order after moving the block holding `slotId` past its neighbouring block; null at either end. */
export function moveBlock(slots: readonly SupersetMember[], slotId: string, by: -1 | 1): string[] | null {
  const blocks = slotBlocks(slots);
  const { index, block } = blockOf(blocks, slotId);
  const other = index + by;
  const neighbour = blocks[other];
  if (neighbour === undefined) return null;
  blocks[index] = neighbour;
  blocks[other] = block;
  return blocks.flatMap(blockSlots).map((s) => s.id);
}

/** The slot order after swapping `slotId` with its neighbour in the same Superset; null at the Superset's ends or for a single slot. */
export function moveWithinSuperset(slots: readonly SupersetMember[], slotId: string, by: -1 | 1): string[] | null {
  const blocks = slotBlocks(slots);
  const { block } = blockOf(blocks, slotId);
  if (block.kind === "slot") return null;
  const index = block.slots.findIndex((s) => s.id === slotId);
  const slot = block.slots[index];
  const neighbour = block.slots[index + by];
  if (slot === undefined || neighbour === undefined) return null;
  block.slots[index] = neighbour;
  block.slots[index + by] = slot;
  return blocks.flatMap(blockSlots).map((s) => s.id);
}

// A delete with an Undo on offer has not happened yet: the item is still stored, and the screen does not show it. The
// edits made meanwhile are of what shows; the three functions below keep the hidden one where Undo can bring it back.

/**
 * The whole order when the items that show are put in the order `shownIds` while `hiddenId` waits to be deleted. A hidden
 * Exercise Slot whose Superset still shows stays in it: after the slot of it that it followed, else before the Superset.
 * Otherwise it comes after what stood before it, the whole of that Superset, or first. Workout Templates, which have no
 * Supersets, keep their place the same way. With nothing hidden this is `shownIds`.
 */
export function orderKeeping(items: readonly SupersetMember[], hiddenId: string | null, shownIds: readonly string[]): string[] {
  const at = items.findIndex((item) => item.id === hiddenId);
  const hidden = items[at];
  const order = [...shownIds];
  if (hidden === undefined) return order;
  const supersetOf = new Map(items.map((item) => [item.id, item.supersetId]));
  const inSuperset = (id: string | undefined, supersetId: string | null) => supersetId !== null && supersetOf.get(id!) === supersetId;
  const partners = order.filter((id) => inSuperset(id, hidden.supersetId));
  let to: number;
  if (partners.length > 0) {
    const followed = items.slice(0, at).findLast((item) => item.supersetId === hidden.supersetId);
    to = followed ? order.indexOf(followed.id) + 1 : order.indexOf(partners[0]!);
  } else {
    const before = items[at - 1];
    to = before ? 1 + Math.max(...order.flatMap((id, i) => (id === before.id || inSuperset(id, before.supersetId) ? [i] : []))) : 0;
  }
  order.splice(to, 0, hidden.id);
  return order;
}

/**
 * What grouping the shown slots `slotIds` takes while `hiddenId` waits to be deleted: the whole order to store first, and
 * the slots to group. A hidden slot whose Superset is being grouped goes with it; any other ends up outside the new one.
 */
export function groupingKeeping(
  slots: readonly SupersetMember[],
  hiddenId: string | null,
  slotIds: readonly string[],
): { order: string[]; slotIds: string[] } {
  const hidden = slots.find((s) => s.id === hiddenId);
  const grouped = new Set(slotIds);
  if (hidden && hidden.supersetId !== null && slots.some((s) => grouped.has(s.id) && s.supersetId === hidden.supersetId)) {
    return { order: slots.map((s) => s.id), slotIds: [...slotIds, hidden.id] };
  }
  // Ordered as if already grouped, so a hidden slot between them moves past the whole group.
  const asGrouped = slots.map((s) => (grouped.has(s.id) ? { id: s.id, supersetId: "being grouped" } : s));
  const shownIds = slots.filter((s) => s.id !== hiddenId).map((s) => s.id);
  return { order: orderKeeping(asGrouped, hiddenId, shownIds), slotIds: [...slotIds] };
}

/**
 * Where a copy of slot `id` goes: right after it, in its Superset. When `hiddenId` is the only other slot of that
 * Superset, `id` shows as a single slot, so the copy is single too and goes after the Superset.
 */
export function copyPlacement(
  slots: readonly SupersetMember[],
  id: string,
  hiddenId: string | null,
): { after: string; supersetId: string | null } {
  const { block } = blockOf(slotBlocks(slots), id);
  const members = blockSlots(block);
  const alone = members.length > 1 && members.every((s) => s.id === id || s.id === hiddenId);
  if (alone) return { after: members.at(-1)!.id, supersetId: null };
  return { after: id, supersetId: block.kind === "slot" ? block.slot.supersetId : block.supersetId };
}

/** A Session Exercise as far as putting one back goes. */
export interface SessionMember extends SupersetMember {
  status: "active" | "skipped" | "swapped";
}

/**
 * The order of a Session's Exercises once `removed` is put back among `rows`, those there are now, in order. `stood` is the order
 * they had as it was removed. It goes after the nearest of those before it that is still there, past what has since been swapped in
 * for that one, or else first. Where that would split a Superset of active ones, it goes to the nearest place that does not.
 */
export function orderRestoring(stood: readonly string[], rows: readonly SessionMember[], removed: SessionMember): string[] {
  const before = stood.slice(0, stood.indexOf(removed.id)).findLast((id) => rows.some((row) => row.id === id));
  let at = rows.findIndex((row) => row.id === before) + 1;
  while (rows[at - 1]?.status === "swapped" && rows[at] && !stood.includes(rows[at]!.id)) at += 1;
  const placed = (to: number) => [...rows.slice(0, to), removed, ...rows.slice(to)];
  const fits = (to: number) => supersetsStayTogether(placed(to).filter((row) => row.status === "active"));
  // The place itself first, then further from it, later before earlier.
  const places = Array.from({ length: rows.length + 1 }, (_, to) => to).sort((a, b) => Math.abs(a - at) - Math.abs(b - at) || b - a);
  return placed(places.find(fits) ?? at).map(({ id }) => id);
}

/** Whether every Superset's Exercise Slots are adjacent in this order. */
export function supersetsStayTogether(slots: readonly SupersetMember[]): boolean {
  const seen = new Set<string>();
  for (const run of runs(slots)) {
    const supersetId = run[0].supersetId;
    if (supersetId === null) continue;
    if (seen.has(supersetId)) return false;
    seen.add(supersetId);
  }
  return true;
}
