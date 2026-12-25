import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { View } from "react-native";
import type { Program } from "../data/api";
import { colors } from "../theme";
import { useAppData } from "./AppDataProvider";
import { ExerciseThumb } from "./ExercisePhoto";
import { NameSheet } from "./NameSheet";
import { ProgramForm } from "./ProgramForm";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { Icon } from "./ui/Icon";
import { ItemMenu } from "./ui/ItemMenu";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { useUndoableDelete } from "./useUndoableDelete";

/** Each Program on one row: its name, how many Workout Templates it has and its Goal Profile, the active one marked. */
export function ProgramsScreen() {
  const api = useAppData();
  const router = useRouter();
  const [programs, setPrograms] = useState(() => api.listPrograms());
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<Program | null>(null);
  const refresh = () => setPrograms(api.listPrograms());
  useFocusEffect(useCallback(() => setPrograms(api.listPrograms()), [api]));
  const open = (id: string) => router.push({ pathname: "/programs/[id]", params: { id } });
  const deletion = useUndoableDelete();

  const row = (program: Program) => {
    const templates = api.listWorkoutTemplates(program.id);
    const count = templates.length;
    const [first] = templates.flatMap(({ id }) => api.listExerciseSlots(id));
    return (
      <View key={program.id} className="flex-row items-center">
        <View className="flex-1">
          <ListRow
            {...(first
              ? { leading: <ExerciseThumb exerciseId={first.exerciseId} size="small" /> }
              : { icon: "clipboard-list-outline" as const })}
            title={program.name}
            subtitle={`${program.active ? "Active · " : ""}${count} ${count === 1 ? "Workout Template" : "Workout Templates"} · ${program.goalProfile}`}
            accessibilityLabel={program.active ? `${program.name}, active` : program.name}
            trailing={program.active ? <Icon name="check-circle" size={20} color={colors["on-tonal"]} /> : undefined}
            chevron={false}
            onPress={() => open(program.id)}
          />
        </View>
        <ItemMenu
          name={program.name}
          items={[
            { label: "Rename", onPress: () => setRenaming(program) },
            {
              label: "Duplicate",
              onPress: () => {
                api.duplicateProgram(program.id);
                refresh();
              },
            },
            {
              label: program.active ? "Make inactive" : "Make active",
              onPress: () => {
                api.setActiveProgram(program.active ? null : program.id);
                refresh();
              },
            },
            {
              label: "Delete",
              danger: true,
              onPress: () =>
                deletion.remove(program.id, `Deleted ${program.name}`, () => {
                  api.deleteProgram(program.id);
                  refresh();
                }),
            },
          ]}
        />
      </View>
    );
  };

  // The new Program's form goes first, where it is seen however many Programs there are.
  const screen = (form: ReactNode, footer: ReactNode) => {
    const shown = programs.filter((p) => p.id !== deletion.hidden);
    return (
      <Screen
        footer={
          <>
            {deletion.snackbar}
            {footer}
          </>
        }
      >
        {form}
        {shown.length === 0 && (
          <EmptyState
            icon="clipboard-list-outline"
            title="No Programs yet."
            message="A Program is your workouts in the order you do them."
          />
        )}
        <View>{shown.map(row)}</View>
        <ListRow icon="dumbbell" title="Exercise library" onPress={() => router.push("/exercises")} />
        {renaming && (
          <NameSheet
            title="Rename Program"
            label="Program name"
            initial={renaming.name}
            submitLabel="Save name"
            onClose={() => setRenaming(null)}
            onSubmit={(name) => {
              api.updateProgram(renaming.id, { name, goalProfile: renaming.goalProfile });
              setRenaming(null);
              refresh();
            }}
          />
        )}
      </Screen>
    );
  };

  if (!adding)
    return screen(null, <Button variant="primary" size="large" icon="plus" label="New Program" onPress={() => setAdding(true)} />);
  return (
    <ProgramForm
      initial={{ name: "", goalProfile: api.getGoalProfile() ?? "Hypertrophy" }}
      submitLabel="Create Program"
      onSubmit={(settings) => {
        // The first Program becomes the active one, and one whose delete still offers Undo is not there to be first.
        deletion.commit();
        const created = api.createProgram(settings);
        setAdding(false);
        refresh();
        open(created.id);
      }}
    >
      {screen}
    </ProgramForm>
  );
}
