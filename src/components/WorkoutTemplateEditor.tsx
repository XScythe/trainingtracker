import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import type { ExerciseSlot, WorkoutTemplate } from "../data/api";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { loadTypeChange, prescriptionSummary, SetPrescriptionForm } from "./SetPrescriptionForm";

/** Edits a Workout Template's ordered Exercise Slots and their Set Prescriptions. */
export function WorkoutTemplateEditor({ template }: { template: WorkoutTemplate }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [slots, setSlots] = useState(() => api.listExerciseSlots(template.id));
  const [editing, setEditing] = useState<string | null>(null);
  const refresh = () => setSlots(api.listExerciseSlots(template.id));
  // The Exercise picker is its own screen; coming back from it shows the slot it added.
  useFocusEffect(useCallback(() => setSlots(api.listExerciseSlots(template.id)), [api, template.id]));
  const move = (index: number, by: -1 | 1) => {
    const ids = slots.map((s) => s.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    api.reorderExerciseSlots(template.id, ids);
    refresh();
  };

  const row = (slot: ExerciseSlot, index: number) => {
    const name = slot.exerciseName ?? slot.exerciseId;
    const changed = loadTypeChange(slot);
    return (
      <View key={slot.id} className="border-b border-gray-200 py-3">
        <Text testID="exercise-slot-name" className="text-base">
          {name}
        </Text>
        {changed && <Text className="text-sm text-amber-700">{changed}</Text>}
        {editing === slot.id ? (
          <SetPrescriptionForm
            slot={slot}
            unit={unit}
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
              {prescriptionSummary(slot, unit)}
            </Text>
            <View className="flex-row flex-wrap">
              <Action label="Edit" name={name} onPress={() => setEditing(slot.id)} />
              <Action label="Move up" name={name} disabled={index === 0} onPress={() => move(index, -1)} />
              <Action label="Move down" name={name} disabled={index === slots.length - 1} onPress={() => move(index, 1)} />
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
      {slots.map(row)}
      <View className="py-4">
        <Action
          label="Add Exercise"
          onPress={() => router.push({ pathname: "/workout-templates/[id]/add-exercise", params: { id: template.id } })}
        />
      </View>
    </ScrollView>
  );
}
