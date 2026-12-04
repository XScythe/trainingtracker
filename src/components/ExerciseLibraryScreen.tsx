import { Link } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, Pressable, ScrollView, Text, TextInput, View } from "react-native";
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
  const exercises = useMemo(
    () => api.listExercises({ search, muscle, equipment }),
    [api, search, muscle, equipment],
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
      <Text className="py-1 text-gray-600">{exercises.length} exercises</Text>
      <FlatList
        data={exercises}
        keyExtractor={(e) => e.id}
        initialNumToRender={20}
        windowSize={7}
        ListEmptyComponent={<Text className="py-4 text-gray-600">No exercises match.</Text>}
        renderItem={({ item }) => (
          <Link href={{ pathname: "/exercises/[id]", params: { id: item.id } }} asChild>
            <Pressable accessibilityRole="link" className="border-b border-gray-200 py-3">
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
