import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { describe, expect, it } from "vitest";
import { slotBlocks, supersetsStayTogether } from "../domain/superset";
import { createAppDataApi, type AppDataApi, type BundledExercise, type ExerciseSlot } from "./api";
import * as schema from "./schema";
import { openTestDatabase } from "./testing";

// A delete with an Undo on offer has not happened yet: the item is hidden but stored. An edit made meanwhile must come out
// as it would had the item already gone, and leave it where Undo can bring it back. Every edit the Program Builder offers,
// over every way four Exercise Slots make Supersets, whichever of them is the hidden one.

const EXERCISES = ["a", "b", "c", "d"];

const exercise = (id: string): BundledExercise => ({
  id,
  name: id,
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: ["Move."],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
});

/** Every way four Exercise Slots in order make Supersets, as the sizes of their blocks. */
const LAYOUTS = [[1, 1, 1, 1], [2, 1, 1], [1, 2, 1], [1, 1, 2], [2, 2], [3, 1], [1, 3], [4]];

const build = (layout: number[]) => {
  const db = openTestDatabase();
  const api = createAppDataApi(db, EXERCISES.map(exercise));
  const program = api.createProgram({ name: "P", goalProfile: "Hypertrophy" });
  const template = api.addWorkoutTemplate(program.id, "Upper A");
  const ids = EXERCISES.map((id) => api.addExerciseSlot(template.id, id).id);
  let at = 0;
  for (const size of layout) {
    if (size > 1) api.groupSuperset(template.id, ids.slice(at, at + size));
    at += size;
  }
  return { image: db.$client.serialize(), templateId: template.id };
};
const built = new Map(LAYOUTS.map((layout) => [layout.join("-"), build(layout)]));
/** A database of its own holding a layout, copied rather than migrated anew: every edit starts from one. */
const setup = (layout: number[]) => {
  const { image, templateId } = built.get(layout.join("-"))!;
  return { api: createAppDataApi(drizzle(new Database(image), { schema }), EXERCISES.map(exercise)), templateId };
};

/** The slots as blocks of their Exercises, e.g. "a b+c d": what a screen shows of them. */
const drawn = (slots: ExerciseSlot[]) =>
  slotBlocks(slots)
    .map((block) => (block.kind === "slot" ? [block.slot] : block.slots).map((s) => s.exerciseId).join("+"))
    .join(" ");
/** `drawn` without one Exercise: a Superset left with one slot shows as a single one. */
const drawnWithout = (slots: ExerciseSlot[], hidden: string) => drawn(slots.filter((s) => s.exerciseId !== hidden));

/** An edit, naming slots by their Exercise and blocks by their place among those shown. */
type Edit =
  | { kind: "duplicate"; exercise: string }
  | { kind: "group"; block: number }
  | { kind: "ungroup"; block: number }
  | { kind: "move"; from: number; to: number }
  | { kind: "move within"; block: number; from: number; to: number };

const moved = <T>(list: readonly T[], from: number, to: number) => {
  const result = [...list];
  result.splice(to, 0, ...result.splice(from, 1));
  return result;
};

/** Every edit offered on the slots that show. */
const editsOf = (shown: ExerciseSlot[]): Edit[] => {
  const blocks = slotBlocks(shown);
  return [
    ...shown.map((s): Edit => ({ kind: "duplicate", exercise: s.exerciseId })),
    ...blocks.slice(1).map((_, block): Edit => ({ kind: "group", block })),
    ...blocks.flatMap((b, block): Edit[] => (b.kind === "superset" ? [{ kind: "ungroup", block }] : [])),
    ...blocks.flatMap((_, from) => blocks.flatMap((__, to): Edit[] => (from === to ? [] : [{ kind: "move", from, to }]))),
    ...blocks.flatMap((b, block): Edit[] =>
      b.kind === "slot"
        ? []
        : b.slots.flatMap((_, from) =>
            b.slots.flatMap((__, to): Edit[] => (from === to ? [] : [{ kind: "move within", block, from, to }])),
          ),
    ),
  ];
};

/** Makes `edit` through the data API as the Workout Template screen does, naming the hidden slot when there is one. */
const apply = (api: AppDataApi, templateId: string, edit: Edit, hidden: string | null) => {
  const all = api.listExerciseSlots(templateId);
  const hiddenId = all.find((s) => s.exerciseId === hidden)?.id ?? null;
  const shown = all.filter((s) => s.id !== hiddenId);
  const blocks = slotBlocks(shown).map((b) => ({ block: b, ids: (b.kind === "slot" ? [b.slot] : b.slots).map((s) => s.id) }));
  switch (edit.kind) {
    case "duplicate":
      api.duplicateExerciseSlot(shown.find((s) => s.exerciseId === edit.exercise)!.id, hiddenId);
      break;
    case "group":
      api.groupSuperset(templateId, [...blocks[edit.block].ids, ...blocks[edit.block + 1].ids], hiddenId);
      break;
    case "ungroup": {
      const { block } = blocks[edit.block];
      if (block.kind === "superset") api.ungroupSuperset(templateId, block.supersetId);
      break;
    }
    case "move":
      api.reorderExerciseSlots(
        templateId,
        moved(blocks, edit.from, edit.to).flatMap((b) => b.ids),
        hiddenId,
      );
      break;
    case "move within":
      api.reorderExerciseSlots(
        templateId,
        blocks.flatMap((b, i) => (i === edit.block ? moved(b.ids, edit.from, edit.to) : b.ids)),
        hiddenId,
      );
  }
};

/** Every Superset has two or more slots, next to each other. */
const expectValidSupersets = (slots: ExerciseSlot[]) => {
  expect(supersetsStayTogether(slots)).toBe(true);
  for (const { supersetId } of slots) {
    if (supersetId !== null) expect(slots.filter((s) => s.supersetId === supersetId).length).toBeGreaterThan(1);
  }
};

describe("editing Exercise Slots while one waits to be deleted", () => {
  const cases = LAYOUTS.flatMap((layout) => EXERCISES.map((hidden) => [layout.join("-"), hidden, layout] as const));

  it.each(cases)("Supersets %s, %s hidden: every edit comes out as with it gone, and Undo keeps it", (_, hidden, layout) => {
    const before = setup(layout);
    const shown = before.api.listExerciseSlots(before.templateId).filter((s) => s.exerciseId !== hidden);
    for (const edit of editsOf(shown)) {
      const label = JSON.stringify(edit);
      // What the user sees: the hidden slot gone first, then the edit.
      const gone = setup(layout);
      gone.api.deleteExerciseSlot(gone.api.listExerciseSlots(gone.templateId).find((s) => s.exerciseId === hidden)!.id);
      apply(gone.api, gone.templateId, edit, null);
      const expected = drawn(gone.api.listExerciseSlots(gone.templateId));

      const pending = setup(layout);
      const original = pending.api.listExerciseSlots(pending.templateId);
      apply(pending.api, pending.templateId, edit, hidden);
      const slots = pending.api.listExerciseSlots(pending.templateId);
      expectValidSupersets(slots);

      // Undo: the hidden slot shows again, in the Superset it was in unless it is that Superset which was ungrouped.
      const restored = slots.find((s) => s.exerciseId === hidden);
      const wasWith = original.find((s) => s.exerciseId === hidden)?.supersetId ?? null;
      const partners = original.filter((s) => wasWith !== null && s.supersetId === wasWith && s.exerciseId !== hidden);
      const ungrouped = edit.kind === "ungroup" ? slotBlocks(shown)[edit.block] : undefined;
      // By Exercise: the two databases give their Supersets different ids.
      const itsOwnUngrouped =
        ungrouped?.kind === "superset" && ungrouped.slots.some((s) => partners.some((p) => p.exerciseId === s.exerciseId));
      const stays = partners.length > 0 && !itsOwnUngrouped;
      const parted = partners.filter((p) => slots.find((s) => s.id === p.id)?.supersetId !== restored?.supersetId);
      expect({
        label,
        shown: drawnWithout(slots, hidden),
        kept: restored !== undefined,
        inSuperset: restored?.supersetId !== null,
        parted: stays ? parted.map((p) => p.exerciseId) : [],
      }).toEqual({ label, shown: expected, kept: true, inSuperset: stays, parted: [] });

      // Undo's time up: the slot goes, leaving what the user saw.
      pending.api.deleteExerciseSlot(restored?.id ?? "");
      expect({ label, shown: drawn(pending.api.listExerciseSlots(pending.templateId)) }).toEqual({ label, shown: expected });
    }
  });

  it("leaves a hidden single slot after the slot it followed", () => {
    const { api, templateId } = setup([1, 1, 1, 1]);
    const [a, b, c, d] = api.listExerciseSlots(templateId);
    api.reorderExerciseSlots(templateId, [c.id, a.id, d.id], b.id);
    expect(drawn(api.listExerciseSlots(templateId))).toBe("c a b d");
  });
});

describe("reordering Workout Templates while one waits to be deleted", () => {
  const NAMES = ["A", "B", "C", "D"];
  const cases = NAMES.flatMap((hidden) =>
    [0, 1, 2].flatMap((from) => [0, 1, 2].filter((to) => to !== from).map((to) => [hidden, from, to] as const)),
  );

  it.each(cases)("%s hidden, moving %i to %i", (hidden, from, to) => {
    const api = createAppDataApi(openTestDatabase(), []);
    const program = api.createProgram({ name: "P", goalProfile: "Strength" });
    const templates = NAMES.map((name) => api.addWorkoutTemplate(program.id, name));
    const hiddenId = templates.find((t) => t.name === hidden)!.id;
    const shown = templates.filter((t) => t.id !== hiddenId);
    const order = moved(shown, from, to);
    api.reorderWorkoutTemplates(
      program.id,
      order.map((t) => t.id),
      hiddenId,
    );
    const after = api.listWorkoutTemplates(program.id).map((t) => t.name);
    expect(after.filter((name) => name !== hidden)).toEqual(order.map((t) => t.name));
    // Back after the Workout Template it followed, or first.
    const before = NAMES[NAMES.indexOf(hidden) - 1];
    expect(after.indexOf(hidden)).toBe(before === undefined ? 0 : after.indexOf(before) + 1);
  });
});
