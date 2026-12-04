import { Link } from "expo-router";
import { useMemo, useState } from "react";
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
    <ScrollView horizontal showsHorizontalScrollIndicator={false} className="flex-grow-0 py-1">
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

export function ExerciseLibraryScreen() {
  const api = useAppData();
  const options = useMemo(() => api.getExerciseFilterOptions(), [api]);
  const [search, setSearch] = useState("");
  const [muscle, setMuscle] = useState<string>();
  const [equipment, setEquipment] = useState<string>();
  const [showAll, setShowAll] = useState(false);
  const activeProfile = api.getActiveGymProfile();
  const exercises = useMemo(
    () => api.listExercises({ search, muscle, equipment, activeGymProfileOnly: !showAll }),
    [api, search, muscle, equipment, showAll],
  );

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
      <Text className="py-1 text-gray-600">{exercises.length} exercises</Text>
      <FlatList
        data={exercises}
        keyExtractor={(e) => e.id}
        initialNumToRender={20}
        windowSize={7}
        ListEmptyComponent={<Text className="py-4 text-gray-600">No exercises match.</Text>}
        renderItem={({ item }) => (
          <Link href={{ pathname: "/exercises/[id]", params: { id: item.id } }} asChild>
            <Pressable testID="exercise-row" accessibilityRole="link" className="border-b border-gray-200 py-3">
              <Text className="text-base">{item.name}</Text>
              <Text className="text-sm text-gray-600">
                {item.primaryMuscles.join(", ")}
                {item.equipment ? ` · ${item.equipment}` : ""}
              </Text>
            </Pressable>
          </Link>
        )}
      />
    </View>
  );
}
