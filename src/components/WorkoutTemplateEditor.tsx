import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import type { ExerciseSlot, WorkoutTemplate } from "../data/api";
import { moveBlock, moveWithinSuperset, restAppliesAfter, slotBlocks, supersetGroupProblem } from "../domain/superset";
import { useAppData } from "./AppDataProvider";
import { loadTypeChange, prescriptionDraft, prescriptionSummary, SetPrescriptionForm, type PrescriptionDraft } from "./SetPrescriptionForm";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { EmptyState } from "./ui/EmptyState";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

const nameOf = (slot: ExerciseSlot) => slot.exerciseName ?? slot.exerciseId;

/**
 * Edits a Workout Template's ordered Exercise Slots and their Set Prescriptions, and groups adjacent
 * slots into Supersets, shown as one block that moves as a unit.
 */
export function WorkoutTemplateEditor({ template }: { template: WorkoutTemplate }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [slots, setSlots] = useState(() => api.listExerciseSlots(template.id));
  // The open form's draft lives here, by slot id: grouping, ungrouping or deleting can move the slot
  // into another rendered block, which remounts its form. Null until the user types: the saved values.
  const [editing, setEditing] = useState<{ slotId: string; draft: PrescriptionDraft | null } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const refresh = () => setSlots(api.listExerciseSlots(template.id));
  // The Exercise picker is its own screen; coming back from it shows the slot it added.
  useFocusEffect(useCallback(() => setSlots(api.listExerciseSlots(template.id)), [api, template.id]));
  const reorder = (orderedIds: string[] | null) => {
    if (!orderedIds) return;
    api.reorderExerciseSlots(template.id, orderedIds);
    refresh();
  };
  const toggle = (id: string) => setSelected(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  const groupProblem = supersetGroupProblem(slots, selected);

  const row = (slot: ExerciseSlot, inSuperset: boolean) => {
    const name = nameOf(slot);
    const changed = loadTypeChange(slot);
    const showRest = restAppliesAfter(slots, slot.id);
    const checked = selected.includes(slot.id);
    // In a Superset, Move up and Move down reorder within it; a single slot moves past whole blocks.
    const moveTo = (by: -1 | 1) => (inSuperset ? moveWithinSuperset(slots, slot.id, by) : moveBlock(slots, slot.id, by));
    return (
      <Card key={slot.id}>
        <SectionHeader
          testID="exercise-slot-name"
          title={name}
          action={
            <Chip role="checkbox" label="Select" accessibilityLabel={`Select ${name}`} selected={checked} onPress={() => toggle(slot.id)} />
          }
        />
        {changed && <Text className="font-body text-body text-warning">{changed}</Text>}
        {editing?.slotId === slot.id ? (
          <SetPrescriptionForm
            slot={slot}
            unit={unit}
            draft={editing.draft ?? prescriptionDraft(slot, unit)}
            onDraftChange={(draft) => setEditing({ slotId: slot.id, draft })}
            showRest={showRest}
            onCancel={() => setEditing(null)}
            onSave={(prescription) => {
              api.updateSetPrescription(slot.id, prescription);
              setEditing(null);
              refresh();
            }}
          />
        ) : (
          <>
            <Text testID="exercise-slot-prescription" className="font-body text-body text-text-muted">
              {prescriptionSummary(slot, unit, showRest)}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              <Button label="Edit" name={name} onPress={() => setEditing({ slotId: slot.id, draft: null })} />
              <Button label="Move up" name={name} disabled={moveTo(-1) === null} onPress={() => reorder(moveTo(-1))} />
              <Button label="Move down" name={name} disabled={moveTo(1) === null} onPress={() => reorder(moveTo(1))} />
              <Button
                label="Duplicate"
                name={name}
                onPress={() => {
                  api.duplicateExerciseSlot(slot.id);
                  refresh();
                }}
              />
              <Button
                variant="danger"
                label="Delete"
                name={name}
                onPress={() => {
                  api.deleteExerciseSlot(slot.id);
                  setSelected(selected.filter((s) => s !== slot.id));
                  refresh();
                }}
              />
            </View>
          </>
        )}
      </Card>
    );
  };

  return (
    <Screen
      footer={
        <Button
          variant="primary"
          label="Add Exercise"
          onPress={() => router.push({ pathname: "/workout-templates/[id]/add-exercise", params: { id: template.id } })}
        />
      }
    >
      <Text className="font-display text-title text-text">{template.name}</Text>
      {slots.length === 0 && <EmptyState icon="dumbbell" title="No Exercise Slots yet." />}
      {slotBlocks(slots).map((block) => {
        if (block.kind === "slot") return row(block.slot, false);
        const names = block.slots.map(nameOf).join(" + ");
        const first = block.slots[0].id;
        return (
          <View
            key={block.supersetId}
            testID="superset"
            accessibilityLabel={`Superset ${names}`}
            className="gap-2 border-l-4 border-info pl-3"
          >
            <SectionHeader title="Superset" />
            <View className="flex-row flex-wrap gap-2">
              <Button
                label="Move Superset up"
                name={names}
                disabled={moveBlock(slots, first, -1) === null}
                onPress={() => reorder(moveBlock(slots, first, -1))}
              />
              <Button
                label="Move Superset down"
                name={names}
                disabled={moveBlock(slots, first, 1) === null}
                onPress={() => reorder(moveBlock(slots, first, 1))}
              />
              <Button
                label="Ungroup"
                name={names}
                onPress={() => {
                  api.ungroupSuperset(template.id, block.supersetId);
                  refresh();
                }}
              />
            </View>
            {block.slots.map((slot) => row(slot, true))}
          </View>
        );
      })}
      {selected.length > 0 && (
        <Card>
          {groupProblem && <Text className="font-body text-body text-text-muted">{groupProblem}</Text>}
          <View className="flex-row flex-wrap gap-2">
            <Button
              label="Group into Superset"
              disabled={groupProblem !== null}
              onPress={() => {
                api.groupSuperset(template.id, selected);
                setSelected([]);
                refresh();
              }}
            />
            <Button label="Clear selection" onPress={() => setSelected([])} />
          </View>
        </Card>
      )}
    </Screen>
  );
}
