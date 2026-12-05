/**
 * Supersets: two or more adjacent Exercise Slots of a Workout Template performed back to back; the
 * Rest Timer starts only after the last one. A slot belongs to a Superset by sharing its `supersetId`
 * with its neighbours; a slot alone with its `supersetId` counts as a single slot.
 */
export interface SupersetMember {
  id: string;
  supersetId: string | null;
}

/** One unit of a Workout Template's order: a single Exercise Slot or a whole Superset. */
export type SlotBlock<T extends SupersetMember> = { kind: "slot"; slot: T } | { kind: "superset"; supersetId: string; slots: T[] };

/** Which Superset each Exercise Slot is in, by slot id; null for a single slot. */
export type SupersetAssignment = Map<string, string | null>;

/** Maximal runs of adjacent slots sharing a non-null Superset id, and single slots, in order. */
function runs<T extends SupersetMember>(slots: readonly T[]): T[][] {
  const result: T[][] = [];
  for (const slot of slots) {
    const last = result.at(-1);
    if (last && slot.supersetId !== null && last[0].supersetId === slot.supersetId) last.push(slot);
    else result.push([slot]);
  }
  return result;
}

/** A Workout Template's Exercise Slots, in order, as blocks: each single slot, or each Superset of two or more. */
export function slotBlocks<T extends SupersetMember>(slots: readonly T[]): SlotBlock<T>[] {
  return runs(slots).map((run) =>
    run.length > 1 ? { kind: "superset", supersetId: run[0].supersetId!, slots: run } : { kind: "slot", slot: run[0] },
  );
}

const blockSlots = <T extends SupersetMember>(block: SlotBlock<T>): T[] => (block.kind === "slot" ? [block.slot] : block.slots);

function blockIndexOf<T extends SupersetMember>(blocks: SlotBlock<T>[], slotId: string): number {
  const index = blocks.findIndex((b) => blockSlots(b).some((s) => s.id === slotId));
  if (index < 0) throw new RangeError(`no Exercise Slot ${slotId} in the Workout Template`);
  return index;
}

/** Whether the Set Prescription's rest follows this slot: after a single slot, or after the last slot of a Superset. */
export function restAppliesAfter(slots: readonly SupersetMember[], slotId: string): boolean {
  const blocks = slotBlocks(slots);
  return blockSlots(blocks[blockIndexOf(blocks, slotId)]).at(-1)!.id === slotId;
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
  if (positions.at(-1)! - positions[0] !== positions.length - 1) return "A Superset's Exercise Slots must be next to each other.";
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

/** The slot order after moving the block holding `slotId` past its neighbouring block; null at either end. */
export function moveBlock(slots: readonly SupersetMember[], slotId: string, by: -1 | 1): string[] | null {
  const blocks = slotBlocks(slots);
  const index = blockIndexOf(blocks, slotId);
  const other = index + by;
  if (other < 0 || other >= blocks.length) return null;
  [blocks[index], blocks[other]] = [blocks[other], blocks[index]];
  return blocks.flatMap(blockSlots).map((s) => s.id);
}

/** The slot order after swapping `slotId` with its neighbour in the same Superset; null at the Superset's ends or for a single slot. */
export function moveWithinSuperset(slots: readonly SupersetMember[], slotId: string, by: -1 | 1): string[] | null {
  const blocks = slotBlocks(slots);
  const block = blocks[blockIndexOf(blocks, slotId)];
  if (block.kind === "slot") return null;
  const index = block.slots.findIndex((s) => s.id === slotId);
  const other = index + by;
  if (other < 0 || other >= block.slots.length) return null;
  [block.slots[index], block.slots[other]] = [block.slots[other], block.slots[index]];
  return blocks.flatMap(blockSlots).map((s) => s.id);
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
