import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import type { Exercise } from "../data/api";
import type { SessionExercise } from "../data/sessions";
import { useAppData } from "./AppDataProvider";
import { ExercisePreview, exerciseDetails } from "./ExerciseFinder";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { SwitchRow } from "./ui/SwitchRow";

/**
 * The Alternatives of a Session Exercise to swap it for, Same Pattern then Same Muscles, from the active Gym
 * Profile and never an Excluded Exercise, with the choice of also updating the Workout Template's Exercise Slot.
 */
export function SwapExerciseScreen({
  exercise,
  canUpdateWorkoutTemplate,
  onSwap,
}: {
  exercise: SessionExercise;
  /** False when the Exercise has no Exercise Slot left to update: added freestyle, or its slot was deleted. */
  canUpdateWorkoutTemplate: boolean;
  onSwap: (exerciseId: string, updateWorkoutTemplate: boolean) => void;
}) {
  const api = useAppData();
  const router = useRouter();
  const [updateWorkoutTemplate, setUpdateWorkoutTemplate] = useState(false);
  const { samePattern, sameMuscles } = api.getAlternatives(exercise.exerciseId);
  // Same Muscles includes the Same Pattern results; each Alternative is listed once, under the closest kind.
  const shown = new Set(samePattern.map((e) => e.id));
  const lists = [
    { title: "Same Pattern", items: samePattern },
    { title: "Same Muscles", items: sameMuscles.filter((e) => !shown.has(e.id)) },
  ];
  const option = (e: Exercise) => (
    <View key={e.id} className="flex-row items-center gap-3">
      <ExercisePreview exercise={e} onOpen={() => router.push({ pathname: "/exercises/[id]", params: { id: e.id } })} />
      <View className="flex-1">
        <ListRow
          title={e.name}
          titleLines={2}
          subtitle={exerciseDetails(e)}
          oneLineSubtitle
          chevron={false}
          accessibilityLabel={`Swap to ${e.name}`}
          onPress={() => onSwap(e.id, canUpdateWorkoutTemplate && updateWorkoutTemplate)}
        />
      </View>
    </View>
  );
  return (
    <Screen>
      <SectionHeader variant="title" title={`Swap ${exercise.exerciseName ?? exercise.exerciseId}`} />
      {canUpdateWorkoutTemplate && (
        <SwitchRow label="Also update the Workout Template" value={updateWorkoutTemplate} onValueChange={setUpdateWorkoutTemplate} />
      )}
      {samePattern.length + sameMuscles.length === 0 && <EmptyState title="No Alternatives for the active Gym Profile." />}
      {lists.map(({ title, items }) =>
        items.length === 0 ? null : (
          <View key={title} className="gap-2">
            <SectionHeader title={title} />
            <Card>{items.map(option)}</Card>
          </View>
        ),
      )}
    </Screen>
  );
}
