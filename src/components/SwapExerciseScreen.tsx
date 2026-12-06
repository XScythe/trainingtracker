import { useState } from "react";
import { ScrollView, Switch, Text, View } from "react-native";
import type { Exercise } from "../data/api";
import type { SessionExercise } from "../data/sessions";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";

/**
 * The Alternatives of a Session Exercise to swap it for, Same Pattern then Same Muscles, from the active Gym
 * Profile and never an Excluded Exercise, with the choice of also updating the Workout Template's Exercise Slot.
 */
export function SwapExerciseScreen({
  exercise,
  canUpdateWorkoutTemplate,
  onSwap,
  onCancel,
}: {
  exercise: SessionExercise;
  /** False when the Exercise has no Exercise Slot left to update: added freestyle, or its slot was deleted. */
  canUpdateWorkoutTemplate: boolean;
  onSwap: (exerciseId: string, updateWorkoutTemplate: boolean) => void;
  onCancel: () => void;
}) {
  const api = useAppData();
  const [updateWorkoutTemplate, setUpdateWorkoutTemplate] = useState(false);
  const { samePattern, sameMuscles } = api.getAlternatives(exercise.exerciseId);
  // Same Muscles includes the Same Pattern results; each Alternative is listed once, under the closest kind.
  const shown = new Set(samePattern.map((e) => e.id));
  const lists = [
    { title: "Same Pattern", items: samePattern },
    { title: "Same Muscles", items: sameMuscles.filter((e) => !shown.has(e.id)) },
  ];
  const option = (e: Exercise) => (
    <Action key={e.id} label="Swap to" name={e.name} onPress={() => onSwap(e.id, canUpdateWorkoutTemplate && updateWorkoutTemplate)} />
  );
  return (
    <ScrollView className="flex-1 bg-white px-4 pt-2" keyboardShouldPersistTaps="handled">
      <View className="flex-row items-center justify-between">
        <Text className="text-lg font-bold">{`Swap ${exercise.exerciseName ?? exercise.exerciseId}`}</Text>
        <Action label="Cancel" onPress={onCancel} />
      </View>
      {canUpdateWorkoutTemplate && (
        <View className="flex-row items-center justify-between py-2">
          <Text>Also update the Workout Template</Text>
          <Switch
            accessibilityLabel="Also update the Workout Template"
            value={updateWorkoutTemplate}
            onValueChange={setUpdateWorkoutTemplate}
          />
        </View>
      )}
      {samePattern.length + sameMuscles.length === 0 && (
        <Text className="py-3 text-gray-600">No Alternatives for the active Gym Profile.</Text>
      )}
      {lists.map(({ title, items }) =>
        items.length === 0 ? null : (
          <View key={title}>
            <Text className="mt-4 font-semibold">{title}</Text>
            {items.map(option)}
          </View>
        ),
      )}
    </ScrollView>
  );
}
