import { useLocalSearchParams, useRouter } from "expo-router";
import { useAppData } from "../../../../../src/components/AppDataProvider";
import { liveSessionOf } from "../../../../../src/components/session/liveSessionModule";
import { SwapExerciseScreen } from "../../../../../src/components/SwapExerciseScreen";
import { EmptyState } from "../../../../../src/components/ui/EmptyState";
import { Screen } from "../../../../../src/components/ui/Screen";

/** @public Consumed by expo-router. Picks an Alternative to swap a Session Exercise for. */
export default function SwapSessionExerciseRoute() {
  const { id, sessionExerciseId } = useLocalSearchParams<{ id: string; sessionExerciseId: string }>();
  const api = useAppData();
  const router = useRouter();
  const exercise = api.getSession(id)?.exercises.find((e) => e.id === sessionExerciseId);
  if (!exercise || exercise.status !== "active")
    return (
      <Screen>
        <EmptyState title="Exercise not found." />
      </Screen>
    );
  return (
    <SwapExerciseScreen
      exercise={exercise}
      canUpdateWorkoutTemplate={api.canUpdateExerciseSlot(exercise.id)}
      onSwap={(exerciseId, updateWorkoutTemplate) => {
        liveSessionOf(api, id).swap(sessionExerciseId, exerciseId, { updateWorkoutTemplate });
        router.back();
      }}
    />
  );
}
