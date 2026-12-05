import { Link, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { useAppData } from "./AppDataProvider";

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
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" className="flex-grow-0 py-1">
      {options.map((option) => {
        const on = option === selected;
        return (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityLabel={`${label} ${option}`}
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(on ? undefined : option)}
            className={`mr-2 rounded-full border px-3 py-1 ${on ? "border-black bg-black" : "border-gray-400"}`}
          >
            <Text className={on ? "text-white" : "text-black"}>{option}</Text>
          </Pressable>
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
    <View className="flex-1 bg-white px-4 pt-2">
      <TextInput
        accessibilityLabel="Search exercises"
        placeholder="Search exercises"
        value={search}
        onChangeText={setSearch}
        autoCorrect={false}
        className="rounded-lg border border-gray-400 px-3 py-2"
      />
      <FilterRow label="Muscle" options={options.muscles} selected={muscle} onSelect={setMuscle} />
      <FilterRow label="Equipment" options={options.equipment} selected={equipment} onSelect={setEquipment} />
      {activeProfile && (
        <View className="flex-row items-center justify-between py-1">
          <Text>Show all exercises (not just {activeProfile.name})</Text>
          <Switch accessibilityLabel="Show all exercises" value={showAll} onValueChange={setShowAll} />
        </View>
      )}
      <View className="flex-row items-center justify-between py-1">
        <Text>Show Excluded Exercises</Text>
        <Switch accessibilityLabel="Show Excluded Exercises" value={excluded} onValueChange={setExcluded} />
      </View>
      <View className="flex-row items-center justify-between py-1">
        <Text className="text-gray-600">
          {exercises.length} {excluded ? "excluded " : ""}exercises
        </Text>
        <Link href="/exercises/new" asChild>
          <Pressable accessibilityRole="link">
            <Text className="text-blue-700">New Custom Exercise</Text>
          </Pressable>
        </Link>
      </View>
      <FlatList
        keyboardShouldPersistTaps="handled"
        data={exercises}
        keyExtractor={(e) => e.id}
        initialNumToRender={20}
        windowSize={7}
        ListEmptyComponent={<Text className="py-4 text-gray-600">No exercises match.</Text>}
        renderItem={({ item }) => (
          <View className="flex-row items-center border-b border-gray-200">
            <Link href={{ pathname: "/exercises/[id]", params: { id: item.id } }} asChild>
              <Pressable testID="exercise-row" accessibilityRole="link" className="flex-1 py-3">
                <Text className="text-base">{item.name}</Text>
                <Text className="text-sm text-gray-600">
                  {item.primaryMuscles.join(", ")}
                  {item.equipment ? ` · ${item.equipment}` : ""}
                  {item.custom ? " · custom" : ""}
                </Text>
              </Pressable>
            </Link>
            {item.excluded ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Restore ${item.name}`}
                onPress={() => {
                  api.restoreExercise(item.id);
                  refresh();
                }}
                className="py-3 pl-4"
              >
                <Text className="text-blue-700">Restore</Text>
              </Pressable>
            ) : null}
          </View>
        )}
      />
    </View>
  );
}
