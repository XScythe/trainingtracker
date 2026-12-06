import { useState } from "react";
import { FlatList, Pressable, Switch, Text, TextInput, View } from "react-native";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";

/**
 * Picks an Exercise for a new Exercise Slot or a Session: by default only what the active Gym Profile supports,
 * everything with show all, and never an Excluded Exercise.
 */
export function ExercisePicker({ onPick, onCancel }: { onPick: (exerciseId: string) => void; onCancel: () => void }) {
  const api = useAppData();
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);
  const activeProfile = api.getActiveGymProfile();
  const exercises = api.listExercises({ search, activeGymProfileOnly: !showAll });

  return (
    <View className="flex-1 bg-white px-4 pt-2">
      <View className="flex-row items-center justify-between">
        <Text className="text-lg font-bold">Add Exercise</Text>
        <Action label="Cancel" onPress={onCancel} />
      </View>
      <TextInput
        accessibilityLabel="Search exercises"
        placeholder="Search exercises"
        value={search}
        onChangeText={setSearch}
        autoCorrect={false}
        className="mt-2 rounded-lg border border-gray-400 px-3 py-2"
      />
      {activeProfile && (
        <View className="flex-row items-center justify-between py-1">
          <Text>Show all exercises (not just {activeProfile.name})</Text>
          <Switch accessibilityLabel="Show all exercises" value={showAll} onValueChange={setShowAll} />
        </View>
      )}
      <FlatList
        keyboardShouldPersistTaps="handled"
        data={exercises}
        keyExtractor={(e) => e.id}
        initialNumToRender={20}
        windowSize={7}
        ListEmptyComponent={<Text className="py-4 text-gray-600">No exercises match.</Text>}
        renderItem={({ item }) => (
          <Pressable
            testID="picker-exercise"
            accessibilityRole="button"
            accessibilityLabel={`Add ${item.name}`}
            onPress={() => onPick(item.id)}
            className="border-b border-gray-200 py-3"
          >
            <Text className="text-base">{item.name}</Text>
            <Text className="text-sm text-gray-600">
              {item.primaryMuscles.join(", ")}
              {item.equipment ? ` · ${item.equipment}` : ""}
            </Text>
          </Pressable>
        )}
      />
    </View>
  );
}
