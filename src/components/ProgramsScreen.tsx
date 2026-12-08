import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { ProgramForm } from "./ProgramForm";

export function ProgramsScreen() {
  const api = useAppData();
  const router = useRouter();
  const [programs, setPrograms] = useState(() => api.listPrograms());
  const [adding, setAdding] = useState(false);
  const refresh = () => setPrograms(api.listPrograms());
  useFocusEffect(useCallback(() => setPrograms(api.listPrograms()), [api]));
  const open = (id: string) => router.push({ pathname: "/programs/[id]", params: { id } });

  return (
    <ScrollView className="flex-1 bg-white px-4 pt-2" keyboardShouldPersistTaps="handled">
      {programs.length === 0 && <Text className="py-3 text-gray-600">No Programs yet.</Text>}
      {programs.map((program) => (
        <View key={program.id} className="border-b border-gray-200 py-3">
          <Text className="text-base">{program.active ? `${program.name} (active)` : program.name}</Text>
          <Text className="text-sm text-gray-600">{program.goalProfile}</Text>
          <View className="flex-row flex-wrap">
            <Action
              label={program.active ? "Deactivate" : "Activate"}
              name={program.name}
              onPress={() => {
                api.setActiveProgram(program.active ? null : program.id);
                refresh();
              }}
            />
            <Action label="Edit" name={program.name} onPress={() => open(program.id)} />
            <Action
              label="Delete"
              name={program.name}
              onPress={() => {
                api.deleteProgram(program.id);
                refresh();
              }}
            />
          </View>
        </View>
      ))}
      <View className="py-4">
        {adding ? (
          <ProgramForm
            initial={{ name: "", goalProfile: api.getGoalProfile() ?? "Hypertrophy" }}
            submitLabel="Create Program"
            onSubmit={(settings) => {
              const created = api.createProgram(settings);
              setAdding(false);
              refresh();
              open(created.id);
            }}
          />
        ) : (
          <Action label="New Program" onPress={() => setAdding(true)} />
        )}
      </View>
    </ScrollView>
  );
}
