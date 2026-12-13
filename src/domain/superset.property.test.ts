import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  groupSuperset,
  moveBlock,
  moveWithinSuperset,
  normalizeSupersets,
  restAppliesAfter,
  slotBlocks,
  supersetsStayTogether,
  type SupersetAssignment,
  type SupersetMember,
} from "./superset";

/** A Workout Template's Exercise Slots in any state an edit can leave: Supersets split apart or down to one slot included. */
const anySlots = fc
  .array(fc.constantFrom(null, "a", "b", "c"), { minLength: 1, maxLength: 8 })
  .map((ids): SupersetMember[] => ids.map((supersetId, i) => ({ id: `slot-${i}`, supersetId })));

const counter = () => {
  let n = 0;
  return () => `new-${n++}`;
};

const assigned = (slots: readonly SupersetMember[], assignment: SupersetAssignment) =>
  slots.map((s) => ({ id: s.id, supersetId: assignment.get(s.id)! }));
const normalized = (slots: readonly SupersetMember[]) => assigned(slots, normalizeSupersets(slots, counter()));

/** Which neighbouring slots are performed back to back. */
const joins = (slots: readonly SupersetMember[]) =>
  slots.slice(1).map((s, i) => s.supersetId !== null && s.supersetId === slots[i].supersetId);

const slotsAndOne = anySlots.map(normalized).chain((slots) => fc.tuple(fc.constant(slots), fc.constantFrom(...slots.map((s) => s.id))));
const direction = fc.constantFrom(-1 as const, 1 as const);
const inOrder = (slots: readonly SupersetMember[], order: readonly string[]) => order.map((id) => slots.find((s) => s.id === id)!);

describe("Supersets, for every order of Exercise Slots", () => {
  it("normalize to adjacent Supersets of two or more, keeping which neighbours are back to back", () => {
    fc.assert(
      fc.property(anySlots, (slots) => {
        const after = normalized(slots);
        expect(supersetsStayTogether(after)).toBe(true);
        for (const { supersetId } of after)
          expect(after.filter((s) => supersetId !== null && s.supersetId === supersetId).length).not.toBe(1);
        expect(joins(after)).toEqual(joins(slots));
        expect(normalized(after)).toEqual(after);
      }),
    );
  });

  it("start the rest after exactly one slot of each single slot or Superset", () => {
    fc.assert(
      fc.property(anySlots, (slots) => {
        expect(slots.filter((s) => restAppliesAfter(slots, s.id))).toHaveLength(slotBlocks(slots).length);
      }),
    );
  });

  it("stay together when a block or a slot within one moves, and moving back restores the order", () => {
    fc.assert(
      fc.property(slotsAndOne, direction, fc.constantFrom(moveBlock, moveWithinSuperset), ([slots, id], by, move) => {
        const order = move(slots, id, by);
        // At the first or last place there is nowhere to move.
        fc.pre(order !== null);
        const moved = inOrder(slots, order);
        expect([...order].sort()).toEqual(slots.map((s) => s.id).sort());
        expect(supersetsStayTogether(moved)).toBe(true);
        expect(move(moved, id, by === 1 ? -1 : 1)).toEqual(slots.map((s) => s.id));
      }),
    );
  });

  it("group any two or more neighbouring slots into one new Superset", () => {
    const range = anySlots
      .filter((slots) => slots.length > 1)
      .chain((slots) =>
        fc
          .tuple(fc.nat(slots.length - 2), fc.integer({ min: 2, max: slots.length }))
          .map(([from, size]) => ({ slots, picked: slots.slice(from, from + size).map((s) => s.id) })),
      );
    fc.assert(
      fc.property(range, ({ slots, picked }) => {
        const after = assigned(slots, groupSuperset(slots, picked, counter()));
        const supersetId = after.find((s) => s.id === picked[0])!.supersetId;
        expect(after.filter((s) => s.supersetId === supersetId).map((s) => s.id)).toEqual(picked);
        expect(supersetsStayTogether(after)).toBe(true);
      }),
    );
  });
});
