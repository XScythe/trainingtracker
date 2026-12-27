import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import type { ExerciseSlot, WorkoutTemplate } from "../data/api";
import { estimateSeconds, setSeconds } from "../domain/session-length";
import { restAppliesAfter, slotBlocks, type SlotBlock } from "../domain/superset";
import { colors } from "../theme";
import { useAppData } from "./AppDataProvider";
import { headerActions } from "./navigation";
import { NameSheet } from "./NameSheet";
import { loadTypeChange, prescriptionDraft, SetPrescriptionSheet, slotSummary, type PrescriptionDraft } from "./SetPrescriptionForm";
import { LengthRow } from "./ExpectedLength";
import { ExerciseThumb } from "./ExercisePhoto";
import { Button } from "./ui/Button";
import { EditableRow } from "./ui/EditableRow";
import { EmptyState } from "./ui/EmptyState";
import { HeaderButton } from "./ui/HeaderButton";
import { Icon } from "./ui/Icon";
import { ItemMenu, type ItemMenuItem } from "./ui/ItemMenu";
import { ListRow } from "./ui/ListRow";
import { ReorderList } from "./ui/ReorderList";
import { Screen } from "./ui/Screen";
import { useUndoableDelete } from "./useUndoableDelete";

const nameOf = (slot: ExerciseSlot) => slot.exerciseName ?? slot.exerciseId;
type Block = SlotBlock<ExerciseSlot>;
const slotsOf = (block: Block) => (block.kind === "slot" ? [block.slot] : block.slots);
const keyOf = (block: Block) => (block.kind === "slot" ? block.slot.id : block.supersetId);

/**
 * A Workout Template's Exercise Slots, one row each: the Exercise and a line summing up its Set Prescription. A row opens
 * the Set Prescription in a sheet; its ⋮ duplicates, groups into a Superset or deletes, and its handle drags it. A
 * Superset is one block that drags as a unit, its slots dragging within it.
 */
export function WorkoutTemplateEditor({ template }: { template: WorkoutTemplate }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [slots, setSlots] = useState(() => api.listExerciseSlots(template.id));
  // The open sheet's draft, by slot id. Null until the user types: the saved values.
  const [editing, setEditing] = useState<{ slotId: string; draft: PrescriptionDraft | null } | null>(null);
  const deletion = useUndoableDelete();
  const [title, setTitle] = useState(template.name);
  const [renaming, setRenaming] = useState(false);
  const [minutes, setMinutes] = useState(template.expectedMinutes);
  const rename = headerActions(() => (
    <HeaderButton quiet icon="pencil-outline" label="Rename Workout Template" onPress={() => setRenaming(true)} />
  ));
  const refresh = () => setSlots(api.listExerciseSlots(template.id));
  // The Exercise picker is its own screen; coming back from it shows the slot it added.
  useFocusEffect(useCallback(() => setSlots(api.listExerciseSlots(template.id)), [api, template.id]));
  const visible = slots.filter((s) => s.id !== deletion.hidden);
  const blocks = slotBlocks(visible);
  // Every edit below is of the slots that show: the one waiting to be deleted is named, so Undo still brings it back.
  const reorder = (ids: string[]) => {
    api.reorderExerciseSlots(template.id, ids, deletion.hidden);
    refresh();
  };
  const groupWithNext = (block: Block) => {
    const next = blocks[blocks.findIndex((b) => keyOf(b) === keyOf(block)) + 1];
    if (!next) return null;
    return () => {
      api.groupSuperset(
        template.id,
        [...slotsOf(block), ...slotsOf(next)].map((s) => s.id),
        deletion.hidden,
      );
      refresh();
    };
  };

  // Each side is a set of its own.
  const [unilateral] = useState(() => new Set(api.listExercises().flatMap((e) => (e.unilateral ? e.id : []))));
  const estimate = estimateSeconds(
    visible.map((slot) => {
      const sets = slot.sets * (unilateral.has(slot.exerciseId) ? 2 : 1);
      return { id: slot.id, supersetId: slot.supersetId, sets, left: sets, setSeconds: setSeconds(slot), restSeconds: slot.restSeconds };
    }),
  );

  const slotRow = (slot: ExerciseSlot, block: Block, handle: ReactNode) => {
    const name = nameOf(slot);
    const changed = loadTypeChange(slot);
    const withNext = block.kind === "slot" ? groupWithNext(block) : null;
    const items: ItemMenuItem[] = [
      {
        label: "Duplicate",
        onPress: () => {
          api.duplicateExerciseSlot(slot.id, deletion.hidden);
          refresh();
        },
      },
      ...(withNext ? [{ label: "Superset with next", onPress: withNext }] : []),
      {
        label: "Delete",
        danger: true,
        onPress: () =>
          deletion.remove(slot.id, `Deleted ${name}`, () => {
            api.deleteExerciseSlot(slot.id);
            refresh();
          }),
      },
    ];
    return (
      <EditableRow handle={handle} menu={<ItemMenu name={name} items={items} />}>
        <ListRow
          testID="exercise-slot"
          leading={<ExerciseThumb exerciseId={slot.exerciseId} size="small" />}
          title={name}
          subtitle={slotSummary(slot, unit, restAppliesAfter(visible, slot.id))}
          chevron={false}
          onPress={() => setEditing({ slotId: slot.id, draft: null })}
        />
        {changed && <Text className="font-body text-caption text-warning">{changed}</Text>}
      </EditableRow>
    );
  };

  const editedSlot = editing && visible.find((s) => s.id === editing.slotId);
  return (
    <Screen
      footer={
        <>
          {deletion.snackbar}
          <Button
            variant="primary"
            size="large"
            icon="plus"
            label="Add Exercise"
            onPress={() => router.push({ pathname: "/workout-templates/[id]/add-exercise", params: { id: template.id } })}
          />
        </>
      }
    >
      <Stack.Screen options={{ title, headerRight: rename }} />
      {visible.length === 0 && <EmptyState icon="dumbbell" title="No Exercises yet" />}
      {visible.length > 0 && (
        <LengthRow
          value={minutes}
          estimateSeconds={estimate}
          onChange={(to) => {
            api.setWorkoutTemplateMinutes(template.id, to);
            setMinutes(to);
          }}
        />
      )}
      <ReorderList
        items={blocks.map((block) => {
          if (block.kind === "slot") {
            return { key: keyOf(block), label: nameOf(block.slot), render: (handle) => slotRow(block.slot, block, handle) };
          }
          const names = block.slots.map(nameOf).join(" + ");
          const withNext = groupWithNext(block);
          return {
            key: keyOf(block),
            label: `Superset ${names}`,
            render: (handle) => (
              <View testID="superset" accessibilityLabel={`Superset ${names}`} className="border-l-4 border-info pl-2">
                <EditableRow
                  handle={handle}
                  menu={
                    <ItemMenu
                      name={names}
                      items={[
                        {
                          label: "Ungroup",
                          onPress: () => {
                            api.ungroupSuperset(template.id, block.supersetId);
                            refresh();
                          },
                        },
                        ...(withNext ? [{ label: "Superset with next", onPress: withNext }] : []),
                      ]}
                    />
                  }
                >
                  <View className="flex-row items-center gap-2">
                    <Icon name="link-variant" size={18} color={colors.info} />
                    <Text className="font-strong text-caption text-text-muted">Superset</Text>
                  </View>
                </EditableRow>
                <ReorderList
                  items={block.slots.map((slot) => ({ key: slot.id, label: nameOf(slot), render: (h) => slotRow(slot, block, h) }))}
                  onReorder={(slotIds) =>
                    reorder(blocks.flatMap((b) => (keyOf(b) === keyOf(block) ? slotIds : slotsOf(b).map((s) => s.id))))
                  }
                />
              </View>
            ),
          };
        })}
        onReorder={(keys) => {
          const byKey = new Map(blocks.map((b) => [keyOf(b), b]));
          reorder(keys.flatMap((key) => slotsOf(byKey.get(key)!).map((s) => s.id)));
        }}
      />
      {editing && editedSlot && (
        <SetPrescriptionSheet
          title={nameOf(editedSlot)}
          slot={editedSlot}
          unit={unit}
          draft={editing.draft ?? prescriptionDraft(editedSlot, unit)}
          onDraftChange={(draft) => setEditing({ slotId: editedSlot.id, draft })}
          showRest={restAppliesAfter(visible, editedSlot.id)}
          onClose={() => setEditing(null)}
          onSave={(prescription) => {
            api.updateSetPrescription(editedSlot.id, prescription);
            setEditing(null);
            refresh();
          }}
        />
      )}
      {renaming && (
        <NameSheet
          title="Rename Workout Template"
          label="Workout Template name"
          initial={title}
          submitLabel="Save name"
          onClose={() => setRenaming(false)}
          onSubmit={(to) => {
            api.renameWorkoutTemplate(template.id, to);
            setTitle(api.getWorkoutTemplate(template.id)!.name);
            setRenaming(false);
          }}
        />
      )}
    </Screen>
  );
}
