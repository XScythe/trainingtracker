import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { ExerciseSlot, WorkoutTemplate } from "../data/api";
import { moveBlock, moveWithinSuperset, restAppliesAfter, slotBlocks, supersetGroupProblem } from "../domain/superset";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { loadTypeChange, prescriptionDraft, prescriptionSummary, SetPrescriptionForm, type PrescriptionDraft } from "./SetPrescriptionForm";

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
      <View key={slot.id} className="border-b border-gray-200 py-3">
        <View className="flex-row items-center">
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={`Select ${name}`}
            accessibilityState={{ checked }}
            onPress={() => toggle(slot.id)}
            className={`mr-3 h-5 w-5 rounded border ${checked ? "border-blue-700 bg-blue-700" : "border-gray-400"}`}
          />
          <Text testID="exercise-slot-name" className="text-base">
            {name}
          </Text>
        </View>
        {changed && <Text className="text-sm text-amber-700">{changed}</Text>}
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
            <Text testID="exercise-slot-prescription" className="text-sm text-gray-600">
              {prescriptionSummary(slot, unit, showRest)}
            </Text>
            <View className="flex-row flex-wrap">
              <Action label="Edit" name={name} onPress={() => setEditing({ slotId: slot.id, draft: null })} />
              <Action label="Move up" name={name} disabled={moveTo(-1) === null} onPress={() => reorder(moveTo(-1))} />
              <Action label="Move down" name={name} disabled={moveTo(1) === null} onPress={() => reorder(moveTo(1))} />
              <Action
                label="Duplicate"
                name={name}
                onPress={() => {
                  api.duplicateExerciseSlot(slot.id);
                  refresh();
                }}
              />
              <Action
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
      </View>
    );
  };

  return (
    <ScrollView className="flex-1 bg-white px-4 pt-2" keyboardShouldPersistTaps="handled">
      <Text className="text-lg font-bold">{template.name}</Text>
      {slots.length === 0 && <Text className="py-3 text-gray-600">No Exercise Slots yet.</Text>}
      {slotBlocks(slots).map((block) => {
        if (block.kind === "slot") return row(block.slot, false);
        const names = block.slots.map(nameOf).join(" + ");
        const first = block.slots[0].id;
        return (
          <View
            key={block.supersetId}
            testID="superset"
            accessibilityLabel={`Superset ${names}`}
            className="my-2 border-l-4 border-blue-700 pl-3"
          >
            <Text className="pt-2 text-sm font-bold text-blue-700">Superset</Text>
            <View className="flex-row flex-wrap">
              <Action
                label="Move Superset up"
                name={names}
                disabled={moveBlock(slots, first, -1) === null}
                onPress={() => reorder(moveBlock(slots, first, -1))}
              />
              <Action
                label="Move Superset down"
                name={names}
                disabled={moveBlock(slots, first, 1) === null}
                onPress={() => reorder(moveBlock(slots, first, 1))}
              />
              <Action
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
        <View className="py-2">
          {groupProblem && <Text className="text-sm text-gray-600">{groupProblem}</Text>}
          <View className="flex-row">
            <Action
              label="Group into Superset"
              disabled={groupProblem !== null}
              onPress={() => {
                api.groupSuperset(template.id, selected);
                setSelected([]);
                refresh();
              }}
            />
            <Action label="Clear selection" onPress={() => setSelected([])} />
          </View>
        </View>
      )}
      <View className="py-4">
        <Action
          label="Add Exercise"
          onPress={() => router.push({ pathname: "/workout-templates/[id]/add-exercise", params: { id: template.id } })}
        />
      </View>
    </ScrollView>
  );
}
