import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import type { Program, WorkoutTemplate } from "../data/api";
import { useAppData } from "./AppDataProvider";
import { ProgramForm } from "./ProgramForm";
import { ProgramInsights, readProgramChecks } from "./ProgramInsights";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { TextField } from "./ui/TextField";

/**
 * Edits a Program's ordered Workout Templates and, below them, shows its Insights and edits its name and Goal Profile.
 */
export function ProgramEditor({ program }: { program: Program }) {
  const api = useAppData();
  const router = useRouter();
  const read = useCallback(
    () => ({
      templates: api.listWorkoutTemplates(program.id),
      // Read anew, for the Goal Profile as last saved.
      checks: readProgramChecks(api, api.getProgram(program.id)!),
    }),
    [api, program.id],
  );
  const [{ templates, checks }, setData] = useState(read);
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const refresh = () => setData(read());
  // Exercise Slots are edited on the Workout Template's own screen; coming back shows what they now add up to.
  useFocusEffect(useCallback(() => setData(read()), [read]));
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
      <Card key={template.id}>
        <TextField label="Workout Template name" value={renaming.name} onChangeText={(name) => setRenaming({ id: template.id, name })} />
        <View className="flex-row flex-wrap gap-2">
          <Button
            label="Save name"
            disabled={renaming.name.trim() === ""}
            onPress={() => {
              api.renameWorkoutTemplate(template.id, renaming.name);
              setRenaming(null);
              refresh();
            }}
          />
          <Button label="Cancel" onPress={() => setRenaming(null)} />
        </View>
      </Card>
    ) : (
      <Card key={template.id}>
        <SectionHeader
          testID="workout-template-name"
          title={template.name}
          action={
            <Button
              label="Exercises"
              name={template.name}
              onPress={() => router.push({ pathname: "/workout-templates/[id]", params: { id: template.id } })}
            />
          }
        />
        <View className="flex-row flex-wrap gap-2">
          <Button label="Move up" name={template.name} disabled={index === 0} onPress={() => move(index, -1)} />
          <Button label="Move down" name={template.name} disabled={index === templates.length - 1} onPress={() => move(index, 1)} />
          <Button label="Rename" name={template.name} onPress={() => setRenaming({ id: template.id, name: template.name })} />
          <Button
            label="Duplicate"
            name={template.name}
            onPress={() => {
              api.duplicateWorkoutTemplate(template.id);
              refresh();
            }}
          />
          <Button
            label="Start Session"
            name={template.name}
            onPress={() => router.push({ pathname: "/sessions/start", params: { workoutTemplateId: template.id } })}
          />
          <Button
            variant="danger"
            label="Delete"
            name={template.name}
            onPress={() => {
              api.deleteWorkoutTemplate(template.id);
              refresh();
            }}
          />
        </View>
      </Card>
    );

  return (
    <ProgramForm
      initial={program}
      submitLabel="Save Program"
      onSubmit={(settings) => {
        api.updateProgram(program.id, settings);
        refresh();
      }}
    >
      {(fields, submit) => (
        <Screen footer={submit}>
          <SectionHeader title="Workout Templates" />
          <View className="gap-2">
            <TextField label="New Workout Template name" value={newName} onChangeText={setNewName} placeholder="e.g. Upper A" />
            <Button
              label="Add Workout Template"
              disabled={newName.trim() === ""}
              onPress={() => {
                api.addWorkoutTemplate(program.id, newName);
                setNewName("");
                refresh();
              }}
            />
          </View>
          {templates.length === 0 && <EmptyState title="No Workout Templates yet." />}
          {templates.map(row)}
          <ListRow icon="dumbbell" title="Exercise library" onPress={() => router.push("/exercises")} />
          <ProgramInsights checks={checks} />
          <SectionHeader title="Details" />
          {fields}
        </Screen>
      )}
    </ProgramForm>
  );
}
