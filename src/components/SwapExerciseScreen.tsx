import { useRouter } from "expo-router";
import { useNavigation, usePreventRemove } from "expo-router/react-navigation";
import { useEffect, useRef, useState, type RefObject } from "react";
import { View } from "react-native";
import type { Exercise } from "../data/api";
import type { SessionExercise } from "../data/sessions";
import { useAppData } from "./AppDataProvider";
import { ExerciseFinder, ExercisePreview, exerciseDetails, type Found } from "./ExerciseFinder";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { SwitchRow } from "./ui/SwitchRow";

/** The actions of the phone's Back, the header's and a press on the tab already on show. */
const BACK = ["GO_BACK", "POP", "POP_TO_TOP"];

/**
 * Back from the search is back to the Alternatives; only a swap leaves the screen from there. Anything else that closes it, as going back
 * to the live Session does, goes through.
 */
function BackToAlternatives({ swapped, onBack }: { swapped: RefObject<boolean>; onBack: () => void }) {
  const navigation = useNavigation();
  const [released, setReleased] = useState(false);
  // Still here after all, because an editor over it was kept: it guards again once it is on show.
  useEffect(() => navigation.addListener("focus", () => setReleased(false)), [navigation]);
  usePreventRemove(!released, ({ data, repeat }) => {
    if (!BACK.includes(data.action.type)) setReleased(true);
    else {
      onBack();
      if (!swapped.current) return;
    }
    repeat();
  });
  return null;
}

/**
 * The Alternatives of a Session Exercise to swap it for, Same Pattern then Same Muscles, from the active Gym
 * Profile and never an Excluded Exercise, or any other that is searched for, with the choice of also updating the Workout Template's Exercise Slot.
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
  const [finding, setFinding] = useState(false);
  const swapped = useRef(false);
  const { samePattern, sameMuscles } = api.getAlternatives(exercise.exerciseId);
  // Same Muscles includes the Same Pattern results; each Alternative is listed once, under the closest kind.
  const shown = new Set(samePattern.map((e) => e.id));
  const lists = [
    { title: "Same Pattern", items: samePattern },
    { title: "Same Muscles", items: sameMuscles.filter((e) => !shown.has(e.id)) },
  ];
  const option = (e: Exercise, subtitle: string = exerciseDetails(e), marked?: Found["marked"]) => (
    <View key={e.id} className="flex-row items-center gap-3">
      <ExercisePreview exercise={e} onOpen={() => router.push({ pathname: "/exercises/[id]", params: { id: e.id } })} />
      <View className="flex-1">
        <ListRow
          title={e.name}
          titleLines={2}
          subtitle={subtitle}
          marked={marked}
          oneLineSubtitle
          chevron={false}
          accessibilityLabel={`Swap to ${e.name}`}
          // The search finds the Exercise itself too.
          disabled={e.id === exercise.exerciseId}
          onPress={() => {
            swapped.current = true;
            onSwap(e.id, canUpdateWorkoutTemplate && updateWorkoutTemplate);
          }}
        />
      </View>
    </View>
  );
  if (finding)
    return (
      <>
        <BackToAlternatives swapped={swapped} onBack={() => setFinding(false)} />
        <ExerciseFinder
          here={[exercise.exerciseId]}
          autoFocus
          renderRow={({ exercise: found, subtitle, marked }) => option(found, subtitle, marked)}
        />
      </>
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
            <Card>{items.map((e) => option(e))}</Card>
          </View>
        ),
      )}
      <Button icon="magnify" label="Another Exercise" onPress={() => setFinding(true)} />
    </Screen>
  );
}
