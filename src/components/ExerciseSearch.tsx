import { useState } from "react";
import { View } from "react-native";
import type { Exercise } from "../data/api";
import { useAppData } from "./AppDataProvider";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { Screen, ScreenList } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { TextField } from "./ui/TextField";

export const exerciseDetails = (e: Exercise) =>
  [e.primaryMuscles.join(", "), e.equipment, e.custom ? "custom" : null, e.excluded ? "excluded" : null].filter(Boolean).join(" · ");

/**
 * Searches the whole library for what a name of an Import Source means. Excluded Exercises and those the active Gym
 * Profile cannot support are listed too: this is history already performed, not a suggestion of what to do.
 */
export function ExerciseSearch({ title, onPick, onCancel }: { title: string; onPick: (exercise: Exercise) => void; onCancel: () => void }) {
  const api = useAppData();
  const [search, setSearch] = useState("");
  const exercises = [...api.listExercises({ search }), ...api.listExercises({ search, excluded: true })];

  return (
    <Screen scroll={false} footer={<Button label="Cancel" onPress={onCancel} />}>
      <ScreenList
        // Android would otherwise detach the search field once scrolled past, while it is being typed into.
        removeClippedSubviews={false}
        ListHeaderComponent={
          <View className="gap-4 pb-4">
            <SectionHeader variant="title" title={title} />
            <TextField testID="exercise-search" label="Search exercises" value={search} onChangeText={setSearch} autoCorrect={false} />
          </View>
        }
        data={exercises}
        keyExtractor={(e) => e.id}
        initialNumToRender={20}
        windowSize={7}
        ListEmptyComponent={<EmptyState title="No exercises match" />}
        renderItem={({ item }) => (
          <ListRow testID="search-result" title={item.name} subtitle={exerciseDetails(item)} onPress={() => onPick(item)} />
        )}
      />
    </Screen>
  );
}
