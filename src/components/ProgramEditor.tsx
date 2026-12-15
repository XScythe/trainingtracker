import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import type { Program, WorkoutTemplate } from "../data/api";
import { useAppData } from "./AppDataProvider";
import { GoalProfileRow } from "./GoalProfileRow";
import { NameSheet } from "./NameSheet";
import { ProgramInsights, readProgramChecks } from "./ProgramInsights";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { ItemMenu } from "./ui/ItemMenu";
import { ListRow } from "./ui/ListRow";
import { ReorderList } from "./ui/ReorderList";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { useUndoableDelete } from "./useUndoableDelete";

/** What a Workout Template holds, in a line under its name. */
const exercisesText = (count: number) => `${count} ${count === 1 ? "Exercise" : "Exercises"}`;

type Sheet = { kind: "add" } | { kind: "rename"; template: WorkoutTemplate } | { kind: "program-name" };

/**
 * A Program's Workout Templates, one row each, then its Insights and its name and Goal Profile. A row opens its
 * Workout Template; its ⋮ holds rename, duplicate, start and delete, and its handle drags it to reorder.
 */
export function ProgramEditor({ program: opened }: { program: Program }) {
  const api = useAppData();
  const router = useRouter();
  const read = useCallback(() => {
    const templates = api.listWorkoutTemplates(opened.id);
    return {
      // Read anew: its name and Goal Profile as last saved.
      program: api.getProgram(opened.id) ?? opened,
      templates: templates.map((template) => ({ template, exercises: api.listExerciseSlots(template.id).length })),
    };
  }, [api, opened]);
  const [data, setData] = useState(read);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const deletion = useUndoableDelete();
  const refresh = () => setData(read());
  // Exercise Slots are edited on the Workout Template's own screen; coming back shows what they now add up to.
  useFocusEffect(useCallback(() => setData(read()), [read]));
  const { program } = data;
  const templates = data.templates.filter(({ template }) => template.id !== deletion.hidden);
  // Leaves out a Workout Template waiting to be deleted, so the Insights are of what stays.
  const checks = readProgramChecks(api, program, deletion.hidden);
  const open = (id: string) => router.push({ pathname: "/workout-templates/[id]", params: { id } });

  return (
    <Screen
      footer={
        <>
          {deletion.snackbar}
          <Button variant="primary" label="Add Workout Template" onPress={() => setSheet({ kind: "add" })} />
        </>
      }
    >
      <Stack.Screen options={{ title: program.name }} />
      <SectionHeader title="Workout Templates" />
      {templates.length === 0 && <EmptyState title="No Workout Templates yet." />}
      <ReorderList
        items={templates.map(({ template, exercises }) => ({
          key: template.id,
          label: template.name,
          render: (handle) => (
            <View className="flex-row items-center">
              {handle}
              <View className="flex-1">
                <ListRow
                  testID="workout-template"
                  title={template.name}
                  subtitle={exercisesText(exercises)}
                  chevron={false}
                  onPress={() => open(template.id)}
                />
              </View>
              <ItemMenu
                name={template.name}
                items={[
                  { label: "Rename", onPress: () => setSheet({ kind: "rename", template }) },
                  {
                    label: "Duplicate",
                    onPress: () => {
                      deletion.commit();
                      api.duplicateWorkoutTemplate(template.id);
                      refresh();
                    },
                  },
                  {
                    label: "Start Session",
                    onPress: () => router.push({ pathname: "/sessions/start", params: { workoutTemplateId: template.id } }),
                  },
                  {
                    label: "Delete",
                    danger: true,
                    onPress: () =>
                      deletion.remove(template.id, `Deleted ${template.name}`, () => {
                        api.deleteWorkoutTemplate(template.id);
                        refresh();
                      }),
                  },
                ]}
              />
            </View>
          ),
        }))}
        onReorder={(ids) => {
          // A delete still waiting would leave the order short of a Workout Template.
          deletion.commit();
          api.reorderWorkoutTemplates(program.id, ids);
          refresh();
        }}
      />
      <ProgramInsights checks={checks} />
      <SectionHeader title="Program" />
      <ListRow
        title="Name"
        accessibilityLabel={`Program name: ${program.name}`}
        trailing={<Text className="font-body text-body text-text-muted">{program.name}</Text>}
        onPress={() => setSheet({ kind: "program-name" })}
      />
      <GoalProfileRow
        value={program.goalProfile}
        onChange={(goalProfile) => {
          api.updateProgram(program.id, { name: program.name, goalProfile });
          refresh();
        }}
      />
      {sheet?.kind === "add" && (
        <NameSheet
          title="New Workout Template"
          label="Workout Template name"
          placeholder="e.g. Upper A"
          submitLabel="Add"
          onClose={() => setSheet(null)}
          onSubmit={(name) => {
            api.addWorkoutTemplate(program.id, name);
            setSheet(null);
            refresh();
          }}
        />
      )}
      {sheet?.kind === "rename" && (
        <NameSheet
          title="Rename Workout Template"
          label="Workout Template name"
          initial={sheet.template.name}
          submitLabel="Save name"
          onClose={() => setSheet(null)}
          onSubmit={(name) => {
            api.renameWorkoutTemplate(sheet.template.id, name);
            setSheet(null);
            refresh();
          }}
        />
      )}
      {sheet?.kind === "program-name" && (
        <NameSheet
          title="Rename Program"
          label="Program name"
          initial={program.name}
          submitLabel="Save name"
          onClose={() => setSheet(null)}
          onSubmit={(name) => {
            api.updateProgram(program.id, { name, goalProfile: program.goalProfile });
            setSheet(null);
            refresh();
          }}
        />
      )}
    </Screen>
  );
}
