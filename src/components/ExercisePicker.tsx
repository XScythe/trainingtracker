import { useState } from "react";
import { FlatList, View } from "react-native";
import { useAppData } from "./AppDataProvider";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { SwitchRow } from "./ui/SwitchRow";
import { TextField } from "./ui/TextField";
import { useKeyboardHeight } from "./useKeyboardHeight";

/**
 * Picks an Exercise for a new Exercise Slot or a Session: by default only what the active Gym Profile supports,
 * everything with show all, and never an Excluded Exercise.
 */
export function ExercisePicker({ onPick, onCancel }: { onPick: (exerciseId: string) => void; onCancel: () => void }) {
  const api = useAppData();
  const keyboardHeight = useKeyboardHeight();
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);
  const activeProfile = api.getActiveGymProfile();
  const exercises = api.listExercises({ search, activeGymProfileOnly: !showAll });

  return (
    <Screen scroll={false}>
      <SectionHeader title="Add Exercise" action={<Button label="Cancel" onPress={onCancel} />} />
      {/* The search field and switch scroll with the results, which fixed above them would leave no room over a keyboard. */}
      <FlatList
        testID="exercise-list"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: keyboardHeight }}
        // Android would otherwise detach the search field once scrolled past, while it is being typed into.
        removeClippedSubviews={false}
        ListHeaderComponent={
          <View className="gap-2 pb-2">
            <TextField label="Search exercises" value={search} onChangeText={setSearch} autoCorrect={false} />
            {activeProfile && (
              <SwitchRow
                label={`Show all exercises (not just ${activeProfile.name})`}
                accessibilityLabel="Show all exercises"
                value={showAll}
                onValueChange={setShowAll}
              />
            )}
          </View>
        }
        data={exercises}
        keyExtractor={(e) => e.id}
        initialNumToRender={20}
        windowSize={7}
        ListEmptyComponent={<EmptyState icon="magnify" title="No exercises match." />}
        renderItem={({ item }) => (
          <View className="border-b border-border">
            <ListRow
              testID="picker-exercise"
              accessibilityLabel={`Add ${item.name}`}
              title={item.name}
              subtitle={`${item.primaryMuscles.join(", ")}${item.equipment ? ` · ${item.equipment}` : ""}`}
              onPress={() => onPick(item.id)}
            />
          </View>
        )}
      />
    </Screen>
  );
}
