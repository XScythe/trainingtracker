import { Link, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, ScrollView, Text, View } from "react-native";
import { useAppData } from "./AppDataProvider";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { SwitchRow } from "./ui/SwitchRow";
import { TextField } from "./ui/TextField";
import { useKeyboardHeight } from "./useKeyboardHeight";

function FilterRow({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string;
  options: string[];
  selected: string | undefined;
  onSelect: (value: string | undefined) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      className="flex-grow-0"
      contentContainerClassName="gap-2"
    >
      {options.map((option) => {
        const on = option === selected;
        return (
          <Chip
            key={option}
            role="checkbox"
            label={option}
            accessibilityLabel={`${label} ${option}`}
            selected={on}
            onPress={() => onSelect(on ? undefined : option)}
          />
        );
      })}
    </ScrollView>
  );
}

/** A facet selection that is dropped once no Exercise has the value, so a chip that is gone never keeps filtering. */
function useFacet(options: readonly string[]) {
  const [selected, setSelected] = useState<string>();
  const live = selected !== undefined && options.includes(selected) ? selected : undefined;
  if (live !== selected) setSelected(undefined);
  return [live, setSelected] as const;
}

export function ExerciseLibraryScreen() {
  const api = useAppData();
  const keyboardHeight = useKeyboardHeight();
  const options = api.getExerciseFilterOptions();
  const [search, setSearch] = useState("");
  const [muscle, setMuscle] = useFacet(options.muscles);
  const [equipment, setEquipment] = useFacet(options.equipment);
  const [showAll, setShowAll] = useState(false);
  const [excluded, setExcluded] = useState(false);
  const [, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useFocusEffect(refresh);
  const activeProfile = api.getActiveGymProfile();
  // Read on every render: refresh() re-renders after Exercises are excluded, restored, created or edited elsewhere.
  // Excluded Exercises are listed whatever the active Gym Profile supports, so each can be restored.
  const exercises = api.listExercises({ search, muscle, equipment, activeGymProfileOnly: !showAll, excluded });

  return (
    <Screen
      scroll={false}
      footer={
        <Link href="/exercises/new" asChild>
          <Button role="link" variant="primary" label="New Custom Exercise" />
        </Link>
      }
    >
      {/* The controls scroll with the results: fixed above them, they leave no room for results over an open keyboard. */}
      <FlatList
        testID="exercise-list"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: keyboardHeight }}
        // Android would otherwise detach the search field once scrolled past, while it is being typed into.
        removeClippedSubviews={false}
        ListHeaderComponent={
          <View className="gap-2 pb-2">
            <TextField label="Search exercises" value={search} onChangeText={setSearch} autoCorrect={false} />
            <FilterRow label="Muscle" options={options.muscles} selected={muscle} onSelect={setMuscle} />
            <FilterRow label="Equipment" options={options.equipment} selected={equipment} onSelect={setEquipment} />
            {activeProfile && (
              <SwitchRow
                label={`Show all exercises (not just ${activeProfile.name})`}
                accessibilityLabel="Show all exercises"
                value={showAll}
                onValueChange={setShowAll}
              />
            )}
            <SwitchRow label="Show Excluded Exercises" value={excluded} onValueChange={setExcluded} />
            <Text className="font-body text-caption text-text-muted">{`${exercises.length} ${excluded ? "excluded " : ""}exercises`}</Text>
          </View>
        }
        data={exercises}
        keyExtractor={(e) => e.id}
        initialNumToRender={20}
        windowSize={7}
        ListEmptyComponent={<EmptyState icon="magnify" title="No exercises match." />}
        renderItem={({ item }) => (
          <View className="flex-row items-center gap-2 border-b border-border">
            <View className="flex-1">
              <Link href={{ pathname: "/exercises/[id]", params: { id: item.id } }} asChild>
                <ListRow
                  role="link"
                  testID="exercise-row"
                  title={item.name}
                  subtitle={`${item.primaryMuscles.join(", ")}${item.equipment ? ` · ${item.equipment}` : ""}${item.custom ? " · custom" : ""}`}
                />
              </Link>
            </View>
            {item.excluded ? (
              <Button
                label="Restore"
                name={item.name}
                onPress={() => {
                  api.restoreExercise(item.id);
                  refresh();
                }}
              />
            ) : null}
          </View>
        )}
      />
    </Screen>
  );
}
