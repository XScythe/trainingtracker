import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import type { Program, WorkoutTemplate } from "../data/api";
import { useAppData } from "./AppDataProvider";
import { ExerciseThumb } from "./ExercisePhoto";
import { ExportProgramSheet } from "./ExportProgramSheet";
import { GoalProfileRow } from "./GoalProfileRow";
import { NameSheet } from "./NameSheet";
import { headerActions } from "./navigation";
import { trainingDaysText } from "./plannedDay";
import { ProgramInsights, readProgramChecks } from "./ProgramInsights";
import { TrainingDaysSheet } from "./TrainingDaysSheet";
import { Button } from "./ui/Button";
import { EditableRow } from "./ui/EditableRow";
import { EmptyState } from "./ui/EmptyState";
import { HeaderButton } from "./ui/HeaderButton";
import { ItemMenu } from "./ui/ItemMenu";
import { ListRow } from "./ui/ListRow";
import { ReorderList } from "./ui/ReorderList";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { useStartSession } from "./useStartSession";
import { useUndoableDelete } from "./useUndoableDelete";

/** What a Workout Template holds, in a line under its name, or what to do about it. */
const contents = (slots: readonly { sets: number }[]) =>
  slots.length === 0
    ? "Tap to add Exercises"
    : `${slots.length} ${slots.length === 1 ? "Exercise" : "Exercises"} · ${slots.reduce((n, { sets }) => n + sets, 0)} sets`;

type Sheet =
  | { kind: "add" }
  | { kind: "rename"; template: WorkoutTemplate }
  | { kind: "program-name" }
  | { kind: "training-days" }
  | { kind: "export" };

/**
 * A Program's Workout Templates, one row each, then its Training Days, its Goal Profile and its Insights; the pencil in the header renames it, and the ⋮ beside it
 * exports it. A row opens its Workout Template; its ⋮ holds rename, duplicate, start and delete, and its handle drags it to reorder.
 */
export function ProgramEditor({ program: opened }: { program: Program }) {
  const api = useAppData();
  const router = useRouter();
  const startSession = useStartSession();
  const read = useCallback(() => {
    const templates = api.listWorkoutTemplates(opened.id);
    return {
      // Read anew: its name and Goal Profile as last saved.
      program: api.getProgram(opened.id) ?? opened,
      trainingDays: api.getTrainingDays(opened.id),
      templates: templates.map((template) => ({ template, slots: api.listExerciseSlots(template.id) })),
    };
  }, [api, opened]);
  const [data, setData] = useState(read);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const deletion = useUndoableDelete();
  const refresh = () => setData(read());
  // Exercise Slots are edited on the Workout Template's own screen; coming back shows what they now add up to.
  useFocusEffect(useCallback(() => setData(read()), [read]));
  const { program, trainingDays } = data;
  const [wasOther] = useState(!program.active);
  const templates = data.templates.filter(({ template }) => template.id !== deletion.hidden);
  // Leaves out a Workout Template waiting to be deleted, so the Insights are of what stays.
  const checks = readProgramChecks(api, program, deletion.hidden);
  const open = (id: string) => router.push({ pathname: "/workout-templates/[id]", params: { id } });

  // Of a Program without an Exercise there is nothing to judge yet, nor to ask advice on.
  const planned = templates.some(({ slots }) => slots.length > 0);

  const actions = headerActions(() => (
    <>
      <HeaderButton quiet icon="pencil-outline" label="Rename Program" onPress={() => setSheet({ kind: "program-name" })} />
      {planned && <ItemMenu name={program.name} items={[{ label: "Export as text", onPress: () => setSheet({ kind: "export" }) }]} />}
    </>
  ));
  return (
    <Screen
      footer={
        <>
          {deletion.snackbar}
          <Button variant="primary" size="large" icon="plus" label="Add Workout Template" onPress={() => setSheet({ kind: "add" })} />
        </>
      }
    >
      <Stack.Screen
        options={{
          title: program.name,
          headerRight: actions,
        }}
      />
      <SectionHeader title="Workout Templates" />
      {templates.length === 0 && (
        <EmptyState title="No Workout Templates yet." message="Add one for each kind of training day, such as Upper A." />
      )}
      <ReorderList
        items={templates.map(({ template, slots }) => ({
          key: template.id,
          label: template.name,
          render: (handle) => (
            <EditableRow
              handle={handle}
              menu={
                <ItemMenu
                  name={template.name}
                  items={[
                    { label: "Rename", onPress: () => setSheet({ kind: "rename", template }) },
                    {
                      label: "Duplicate",
                      onPress: () => {
                        api.duplicateWorkoutTemplate(template.id);
                        refresh();
                      },
                    },
                    {
                      label: "Start Session",
                      onPress: () => startSession(template.id),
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
              }
            >
              <ListRow
                testID="workout-template"
                {...(slots[0] ? { leading: <ExerciseThumb exerciseId={slots[0].exerciseId} size="small" /> } : { icon: "plus" as const })}
                title={template.name}
                subtitle={contents(slots)}
                chevron={false}
                onPress={() => open(template.id)}
              />
            </EditableRow>
          ),
        }))}
        onReorder={(ids) => {
          api.reorderWorkoutTemplates(program.id, ids, deletion.hidden);
          refresh();
        }}
      />
      {/* Once pressed the row stays and says so: the one below would otherwise come under the thumb. */}
      {wasOther && (
        <ListRow
          icon={program.active ? "check-circle" : "check-circle-outline"}
          title={program.active ? "Active" : "Make active"}
          subtitle="Next Up follows the active Program"
          chevron={false}
          {...(!program.active && {
            onPress: () => {
              api.setActiveProgram(program.id);
              refresh();
            },
          })}
        />
      )}
      <ListRow
        icon="calendar-week"
        title="Training days"
        subtitle={trainingDays ? trainingDaysText(trainingDays, api.getFirstWeekday()) : "Not set"}
        onPress={() => setSheet({ kind: "training-days" })}
      />
      <GoalProfileRow
        value={program.goalProfile}
        onChange={(goalProfile) => {
          api.updateProgram(program.id, { name: program.name, goalProfile });
          refresh();
        }}
      />
      {planned && <ProgramInsights checks={checks} />}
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
      {sheet?.kind === "training-days" && (
        <TrainingDaysSheet
          programId={program.id}
          onClose={() => setSheet(null)}
          onSaved={() => {
            setSheet(null);
            refresh();
          }}
        />
      )}
      {sheet?.kind === "export" && <ExportProgramSheet program={program} without={deletion.hidden} onClose={() => setSheet(null)} />}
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
