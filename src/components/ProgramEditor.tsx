import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import type { Program, WorkoutTemplate } from "../data/api";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { ProgramForm } from "./ProgramForm";

/** Edits a Program's name and Goal Profile and its ordered Workout Templates. */
export function ProgramEditor({ program }: { program: Program }) {
  const api = useAppData();
  const router = useRouter();
  const [templates, setTemplates] = useState(() => api.listWorkoutTemplates(program.id));
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const refresh = () => setTemplates(api.listWorkoutTemplates(program.id));
  const move = (index: number, by: -1 | 1) => {
    const ids = templates.map((t) => t.id);
    const [moved, neighbour] = [ids[index], ids[index + by]];
    if (moved === undefined || neighbour === undefined) return;
    ids[index] = neighbour;
    ids[index + by] = moved;
    api.reorderWorkoutTemplates(program.id, ids);
    refresh();
  };
  const row = (template: WorkoutTemplate, index: number) =>
    renaming?.id === template.id ? (
      <View key={template.id} className="border-b border-gray-200 py-3">
        <TextInput
          accessibilityLabel="Workout Template name"
          value={renaming.name}
          onChangeText={(name) => setRenaming({ id: template.id, name })}
          className="border-b border-gray-300 py-1 text-base"
        />
        <View className="flex-row">
          <Action
            label="Save name"
            disabled={renaming.name.trim() === ""}
            onPress={() => {
              api.renameWorkoutTemplate(template.id, renaming.name);
              setRenaming(null);
              refresh();
            }}
          />
          <Action label="Cancel" onPress={() => setRenaming(null)} />
        </View>
      </View>
    ) : (
      <View key={template.id} className="border-b border-gray-200 py-3">
        <Text testID="workout-template-name" className="text-base">
          {template.name}
        </Text>
        <View className="flex-row flex-wrap">
          <Action
            label="Exercises"
            name={template.name}
            onPress={() => router.push({ pathname: "/workout-templates/[id]", params: { id: template.id } })}
          />
          <Action
            label="Start Session"
            name={template.name}
            onPress={() => router.push({ pathname: "/sessions/start", params: { workoutTemplateId: template.id } })}
          />
          <Action label="Move up" name={template.name} disabled={index === 0} onPress={() => move(index, -1)} />
          <Action label="Move down" name={template.name} disabled={index === templates.length - 1} onPress={() => move(index, 1)} />
          <Action label="Rename" name={template.name} onPress={() => setRenaming({ id: template.id, name: template.name })} />
          <Action
            label="Duplicate"
            name={template.name}
            onPress={() => {
              api.duplicateWorkoutTemplate(template.id);
              refresh();
            }}
          />
          <Action
            label="Delete"
            name={template.name}
            onPress={() => {
              api.deleteWorkoutTemplate(template.id);
              refresh();
            }}
          />
        </View>
      </View>
    );

  return (
    <ScrollView className="flex-1 bg-white px-4 pt-2" keyboardShouldPersistTaps="handled">
      <ProgramForm initial={program} submitLabel="Save Program" onSubmit={(settings) => api.updateProgram(program.id, settings)} />
      <Text className="mt-6 text-lg font-bold">Workout Templates</Text>
      {templates.length === 0 && <Text className="py-3 text-gray-600">No Workout Templates yet.</Text>}
      {templates.map(row)}
      <View className="py-4">
        <TextInput
          accessibilityLabel="New Workout Template name"
          value={newName}
          onChangeText={setNewName}
          placeholder="e.g. Upper A"
          className="border-b border-gray-300 py-1 text-base"
        />
        <Action
          label="Add Workout Template"
          disabled={newName.trim() === ""}
          onPress={() => {
            api.addWorkoutTemplate(program.id, newName);
            setNewName("");
            refresh();
          }}
        />
      </View>
    </ScrollView>
  );
}
