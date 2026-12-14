import { describe, expect, it } from "vitest";
import {
  groupSuperset,
  moveBlock,
  moveBlockTo,
  moveWithinSuperset,
  moveWithinSupersetTo,
  normalizeSupersets,
  restAppliesAfter,
  supersetGroupProblem,
  slotBlocks,
  supersetsStayTogether,
  type SupersetMember,
} from "./superset";

/** Exercise Slots in order, written as "id" for a single slot and "id:superset" for a Superset member. */
const slots = (...specs: string[]): SupersetMember[] =>
  specs.map((spec) => {
    const [id, supersetId] = spec.split(":");
    return { id, supersetId: supersetId ?? null };
  });
const ids = (members: readonly SupersetMember[]) => members.map((m) => m.id);
const counter = () => {
  let n = 0;
  return () => `new${++n}`;
};
/** Applies an assignment from slot id to Superset id, as the app data API stores it. */
const assign = (members: SupersetMember[], assignment: Map<string, string | null>) =>
  members.map((m) => ({ id: m.id, supersetId: assignment.get(m.id) ?? null }));

describe("slot blocks", () => {
  it("is empty for a Workout Template without Exercise Slots", () => {
    expect(slotBlocks([])).toEqual([]);
  });

  it("turns each ungrouped Exercise Slot into its own block, in order", () => {
    const template = slots("a", "b");
    expect(slotBlocks(template)).toEqual([
      { kind: "slot", slot: template[0] },
      { kind: "slot", slot: template[1] },
    ]);
  });

  it("turns adjacent Exercise Slots of one Superset into one block between single slots", () => {
    const template = slots("a", "b:x", "c:x", "d:x", "e");
    expect(slotBlocks(template)).toEqual([
      { kind: "slot", slot: template[0] },
      { kind: "superset", supersetId: "x", slots: [template[1], template[2], template[3]] },
      { kind: "slot", slot: template[4] },
    ]);
  });

  it("keeps two neighbouring Supersets apart", () => {
    const blocks = slotBlocks(slots("a:x", "b:x", "c:y", "d:y"));
    expect(blocks.map((b) => (b.kind === "superset" ? ids(b.slots) : [b.slot.id]))).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("treats a Superset with a single Exercise Slot as a single slot", () => {
    const template = slots("a:x", "b");
    expect(slotBlocks(template)).toEqual([
      { kind: "slot", slot: template[0] },
      { kind: "slot", slot: template[1] },
    ]);
  });

  it("keeps whatever else a slot holds", () => {
    const slot = { id: "a", supersetId: "x", exerciseId: "Bench Press" };
    const blocks = slotBlocks([slot, { ...slot, id: "b" }]);
    expect(blocks[0]).toMatchObject({ kind: "superset", slots: [slot, { ...slot, id: "b" }] });
  });
});

describe("rest after an Exercise Slot", () => {
  it("applies after every single slot and only after the last slot of a Superset", () => {
    const template = slots("a", "b:x", "c:x", "d:x", "e");
    expect(template.filter((s) => restAppliesAfter(template, s.id)).map((s) => s.id)).toEqual(["a", "d", "e"]);
  });

  it("applies after a lone member of a Superset", () => {
    expect(restAppliesAfter(slots("a:x", "b"), "a")).toBe(true);
  });

  it("refuses an Exercise Slot that is not in the Workout Template", () => {
    expect(() => restAppliesAfter(slots("a"), "nope")).toThrow(RangeError);
  });
});

describe("grouping into a Superset", () => {
  it("groups two or more adjacent Exercise Slots", () => {
    const template = slots("a", "b", "c", "d");
    const grouped = assign(
      template,
      groupSuperset(template, ["c", "b"], () => "x"),
    );
    expect(grouped).toEqual(slots("a", "b:x", "c:x", "d"));
  });

  it("refuses fewer than two Exercise Slots, slots that are not adjacent, and unknown slots", () => {
    const template = slots("a", "b", "c");
    expect(() => groupSuperset(template, ["a"], () => "x")).toThrow(RangeError);
    expect(() => groupSuperset(template, ["a", "a"], () => "x")).toThrow(RangeError);
    expect(() => groupSuperset(template, ["a", "c"], () => "x")).toThrow(RangeError);
    expect(() => groupSuperset(template, ["a", "nope"], () => "x")).toThrow(RangeError);
  });

  it("says why a selection cannot be grouped, and nothing when it can", () => {
    const template = slots("a", "b", "c");
    expect(supersetGroupProblem(template, ["a", "b"])).toBeNull();
    expect(supersetGroupProblem(template, ["a"])).toBe("Select two or more Exercise Slots to group them into a Superset.");
    expect(supersetGroupProblem(template, ["a", "c"])).toBe("A Superset's Exercise Slots must be next to each other.");
  });

  it("takes the selected slots out of the Supersets they were in, and dissolves a Superset left with one slot", () => {
    const template = slots("a:p", "b:p", "c:p", "d");
    expect(
      assign(
        template,
        groupSuperset(template, ["c", "d"], () => "x"),
      ),
    ).toEqual(slots("a:p", "b:p", "c:x", "d:x"));
    expect(
      assign(
        template,
        groupSuperset(template, ["b", "c", "d"], () => "x"),
      ),
    ).toEqual(slots("a", "b:x", "c:x", "d:x"));
  });

  it("splits a Superset whose middle slots are grouped into two Supersets around them", () => {
    const template = slots("a:p", "b:p", "c:p", "d:p", "e:p", "f:p");
    const grouped = assign(template, groupSuperset(template, ["c", "d"], counter()));
    expect(grouped).toEqual(slots("a:p", "b:p", "c:new1", "d:new1", "e:new2", "f:new2"));
  });
});

describe("normalizing Supersets", () => {
  it("dissolves a Superset left with one Exercise Slot, as after deleting the other of two", () => {
    expect(assign(slots("a:x", "b"), normalizeSupersets(slots("a:x", "b"), counter()))).toEqual(slots("a", "b"));
  });

  it("keeps a Superset that still has two Exercise Slots", () => {
    expect(assign(slots("a:x", "c:x"), normalizeSupersets(slots("a:x", "c:x"), counter()))).toEqual(slots("a:x", "c:x"));
  });

  it("gives each separate run of one Superset its own id", () => {
    const template = slots("a:x", "b:x", "c", "d:x", "e:x", "f:x");
    expect(assign(template, normalizeSupersets(template, counter()))).toEqual(slots("a:x", "b:x", "c", "d:new1", "e:new1", "f:new1"));
  });
});

describe("reordering blocks", () => {
  it("moves a single slot past a whole Superset", () => {
    expect(moveBlock(slots("a", "b:x", "c:x", "d"), "a", 1)).toEqual(["b", "c", "a", "d"]);
    expect(moveBlock(slots("a", "b:x", "c:x", "d"), "d", -1)).toEqual(["a", "d", "b", "c"]);
  });

  it("moves a Superset as a block, from any of its slots", () => {
    expect(moveBlock(slots("a", "b:x", "c:x", "d"), "b", 1)).toEqual(["a", "d", "b", "c"]);
    expect(moveBlock(slots("a", "b:x", "c:x", "d"), "c", -1)).toEqual(["b", "c", "a", "d"]);
    expect(moveBlock(slots("a:x", "b:x", "c:y", "d:y"), "a", 1)).toEqual(["c", "d", "a", "b"]);
  });

  it("is null at either end", () => {
    expect(moveBlock(slots("a:x", "b:x", "c"), "b", -1)).toBeNull();
    expect(moveBlock(slots("a:x", "b:x", "c"), "c", 1)).toBeNull();
  });

  it("refuses an unknown Exercise Slot", () => {
    expect(() => moveBlock(slots("a"), "nope", 1)).toThrow(RangeError);
  });
});

describe("reordering within a Superset", () => {
  it("swaps a slot with its neighbour in the same Superset", () => {
    expect(moveWithinSuperset(slots("a", "b:x", "c:x", "d:x"), "c", -1)).toEqual(["a", "c", "b", "d"]);
    expect(moveWithinSuperset(slots("a", "b:x", "c:x", "d:x"), "c", 1)).toEqual(["a", "b", "d", "c"]);
  });

  it("is null at either end of the Superset and for a single slot", () => {
    expect(moveWithinSuperset(slots("a", "b:x", "c:x"), "b", -1)).toBeNull();
    expect(moveWithinSuperset(slots("a:x", "b:x", "c"), "b", 1)).toBeNull();
    expect(moveWithinSuperset(slots("a", "b"), "a", 1)).toBeNull();
  });
});

describe("dragging to a place", () => {
  const order = slots("a", "b:x", "c:x", "d");

  it.each([
    ["a", 0, ["a", "b", "c", "d"]],
    ["a", 1, ["b", "c", "a", "d"]],
    ["a", 2, ["b", "c", "d", "a"]],
    ["d", 0, ["d", "a", "b", "c"]],
    ["c", 0, ["b", "c", "a", "d"]],
    ["b", 2, ["a", "d", "b", "c"]],
  ])("puts the block of %s at %i", (id, to, expected) => {
    expect(moveBlockTo(order, id, to)).toEqual(expected);
  });

  it.each([
    ["b", 2, ["a", "c", "d", "b", "e"]],
    ["d", 0, ["a", "d", "b", "c", "e"]],
    ["c", 1, ["a", "b", "c", "d", "e"]],
    ["a", 1, ["a", "b", "c", "d", "e"]],
  ])("puts %s at %i of its own Superset, leaving every other block", (id, to, expected) => {
    expect(moveWithinSupersetTo(slots("a", "b:x", "c:x", "d:x", "e"), id, to)).toEqual(expected);
  });

  it("refuses an unknown Exercise Slot", () => {
    expect(() => moveBlockTo(order, "nope", 1)).toThrow(RangeError);
  });
});

describe("Supersets staying together", () => {
  it("holds when every Superset's slots stay adjacent", () => {
    expect(supersetsStayTogether(slots("a", "b:x", "c:x", "d"))).toBe(true);
    expect(supersetsStayTogether(slots("b:x", "c:x", "d:y", "e:y"))).toBe(true);
  });

  it("fails when an order puts another slot between slots of one Superset", () => {
    expect(supersetsStayTogether(slots("b:x", "a", "c:x"))).toBe(false);
    expect(supersetsStayTogether(slots("b:x", "d:y", "c:x", "e:y"))).toBe(false);
  });
});

describe("a selection that names an Exercise Slot twice", () => {
  it("cannot be grouped, though its other slots could", () => {
    expect(supersetGroupProblem(slots("a", "b", "c"), ["a", "b", "a"])).toBe("An Exercise Slot is selected twice.");
  });
});
