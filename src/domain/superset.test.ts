import { describe, expect, it } from "vitest";
import {
  groupSuperset,
  joinSuperset,
  copyPlacement,
  groupingKeeping,
  moveBlock,
  orderKeeping,
  moveWithinSuperset,
  normalizeSupersets,
  restAppliesAfter,
  restSource,
  everInSuperset,
  supersetGroupProblem,
  slotBlocks,
  supersetsStayTogether,
  orderRestoring,
  type SessionMember,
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

describe("joining a Superset", () => {
  const join = (members: SupersetMember[], slotId: string, otherId: string) => {
    const { order, assignment } = joinSuperset(members, slotId, otherId, () => "x");
    return order.map((id) => ({ id, supersetId: assignment.get(id) }));
  };

  it("moves the other behind the first, the two in a new one", () => {
    expect(join(slots("a", "b", "c"), "a", "c")).toEqual(slots("a:x", "c:x", "b"));
    expect(join(slots("a", "b", "c"), "c", "a")).toEqual(slots("b", "c:x", "a:x"));
  });

  it("takes one more into a Superset, behind its last", () => {
    expect(join(slots("a", "b:s", "c:s", "d"), "b", "a")).toEqual(slots("b:s", "c:s", "a:s", "d"));
  });

  it("dissolves the Superset one leaves, and joins no Exercise with its own", () => {
    const members = slots("a", "b:s", "c:s");
    expect(join(members, "a", "b")).toEqual(slots("a:x", "b:x", "c"));
    expect(() => join(members, "b", "c")).toThrow(RangeError);
    expect(() => join(members, "a", "a")).toThrow(RangeError);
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

describe("edits while an Exercise Slot waits to be deleted", () => {
  it("puts the shown order in place as it is with nothing hidden, or with what is hidden elsewhere", () => {
    expect(orderKeeping(slots("a", "b"), null, ["b", "a"])).toEqual(["b", "a"]);
    expect(orderKeeping(slots("a", "b"), "z", ["b", "a"])).toEqual(["b", "a"]);
  });

  it("keeps a hidden single slot after what it followed, the whole of its Superset, or first", () => {
    expect(orderKeeping(slots("a", "h", "b"), "h", ["b", "a"])).toEqual(["b", "a", "h"]);
    expect(orderKeeping(slots("h", "a", "b"), "h", ["b", "a"])).toEqual(["h", "b", "a"]);
    expect(orderKeeping(slots("a:s", "b:s", "h", "c"), "h", ["c", "b", "a"])).toEqual(["c", "b", "a", "h"]);
  });

  it("keeps a hidden slot in its Superset, after the slot of it that it followed, else before it", () => {
    expect(orderKeeping(slots("a:s", "h:s", "b:s", "c"), "h", ["c", "b", "a"])).toEqual(["c", "b", "a", "h"]);
    expect(orderKeeping(slots("h:s", "a:s", "b:s", "c"), "h", ["c", "b", "a"])).toEqual(["c", "h", "b", "a"]);
    expect(orderKeeping(slots("x", "a:s", "h:s"), "h", ["a", "x"])).toEqual(["a", "h", "x"]);
  });

  it("groups a hidden slot with its own Superset, and moves any other out of the new one", () => {
    expect(groupingKeeping(slots("a:s", "h:s", "b"), "h", ["a", "b"])).toEqual({ order: ["a", "h", "b"], slotIds: ["a", "b", "h"] });
    expect(groupingKeeping(slots("a", "h", "b", "c"), "h", ["a", "b"])).toEqual({ order: ["a", "b", "h", "c"], slotIds: ["a", "b"] });
    expect(groupingKeeping(slots("h", "a", "b"), "h", ["a", "b"])).toEqual({ order: ["h", "a", "b"], slotIds: ["a", "b"] });
    expect(groupingKeeping(slots("a", "b"), null, ["a", "b"])).toEqual({ order: ["a", "b"], slotIds: ["a", "b"] });
  });

  it("places a copy after its slot in the same Superset, unless that shows as a single slot", () => {
    expect(copyPlacement(slots("a", "b"), "a", null)).toEqual({ after: "a", supersetId: null });
    expect(copyPlacement(slots("a:s", "b:s"), "a", null)).toEqual({ after: "a", supersetId: "s" });
    expect(copyPlacement(slots("a:s", "h:s", "b:s"), "a", "h")).toEqual({ after: "a", supersetId: "s" });
    expect(copyPlacement(slots("a:s", "h:s"), "a", "h")).toEqual({ after: "h", supersetId: null });
    expect(copyPlacement(slots("h:s", "a:s"), "a", "h")).toEqual({ after: "a", supersetId: null });
    expect(copyPlacement(slots("a", "h"), "a", "h")).toEqual({ after: "a", supersetId: null });
  });
});

describe("the rest of a Superset in a Session", () => {
  const of = (id: string, supersetId: string | null, status: "active" | "skipped" | "swapped" = "active") => ({ id, supersetId, status });

  it("is the last Exercise's, also skipped, and never that of one swapped out", () => {
    const session = [of("a", "s"), of("b", "s", "skipped"), of("c", "s", "swapped"), of("d", null)];
    expect(restSource(session, "a").id).toBe("b");
    expect(restSource(session, "c").id).toBe("b");
    expect(restSource(session, "d").id).toBe("d");
    expect(everInSuperset(session, "a").map(({ id }) => id)).toEqual(["a", "b", "c"]);
  });
});

describe("putting a removed Session Exercise back", () => {
  const statuses = ["active", "skipped", "swapped"] as const;
  /** Every Session of up to `length` rows, each single or of one of two Supersets, whose active ones are each together. */
  const sessions = (length: number): SessionMember[][] =>
    length === 0
      ? [[]]
      : sessions(length - 1).flatMap((rows) =>
          [null, "s", "t"].flatMap((supersetId) => statuses.map((status) => [...rows, { id: `e${rows.length}`, supersetId, status }])),
        );
  const together = (rows: readonly SessionMember[]) => supersetsStayTogether(rows.filter((row) => row.status === "active"));
  const every = [1, 2, 3, 4].flatMap(sessions).filter(together);

  it("is where it stood when nothing changed meanwhile, for every Session of up to four", () => {
    const moved = every.filter((rows) => {
      const stood = rows.map((row) => row.id);
      return rows.some(
        (removed) =>
          orderRestoring(
            stood,
            rows.filter((row) => row !== removed),
            removed,
          ).join() !== stood.join(),
      );
    });
    expect(moved).toEqual([]);
  });

  it("splits no Superset whatever order the others have taken, and moves none of them", () => {
    const orders = <T>(all: readonly T[]): T[][] =>
      all.length === 0 ? [[]] : all.flatMap((first) => orders(all.filter((other) => other !== first)).map((rest) => [first, ...rest]));
    const broken = every.flatMap((rows) =>
      rows.flatMap((removed) =>
        orders(rows.filter((row) => row !== removed))
          .filter(together)
          .flatMap((since) => {
            const order = orderRestoring(
              rows.map((row) => row.id),
              since,
              removed,
            );
            const after = order.map((id) => [...since, removed].find((row) => row.id === id)!);
            const others = order.filter((id) => id !== removed.id).join();
            return together(after) && others === since.map((row) => row.id).join() ? [] : [{ rows, removed, since }];
          }),
      ),
    );
    expect(broken).toEqual([]);
  });

  it("goes after what was swapped in for the one before it", () => {
    const row = (id: string, status: SessionMember["status"] = "active"): SessionMember => ({ id, supersetId: null, status });
    expect(orderRestoring(["a", "b", "c"], [row("a", "swapped"), row("a2"), row("c")], row("b"))).toEqual(["a", "a2", "b", "c"]);
  });
});
