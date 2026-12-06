import { useLocalSearchParams, useRouter } from "expo-router";
import { Text } from "react-native";
import { useAppData } from "../../../src/components/AppDataProvider";
import { SwapExerciseScreen } from "../../../src/components/SwapExerciseScreen";

/** @public Consumed by expo-router. Picks an Alternative to swap a Session Exercise for. */
export default function SwapSessionExerciseRoute() {
  const { id, sessionExerciseId } = useLocalSearchParams<{ id: string; sessionExerciseId: string }>();
  const api = useAppData();
  const router = useRouter();
  const exercise = api.getSession(id)?.exercises.find((e) => e.id === sessionExerciseId);
  if (!exercise || exercise.status !== "active") return <Text className="p-6">Exercise not found.</Text>;
  return (
    <SwapExerciseScreen
      exercise={exercise}
      canUpdateWorkoutTemplate={api.canUpdateExerciseSlot(exercise.id)}
      onCancel={() => router.back()}
      onSwap={(exerciseId, updateWorkoutTemplate) => {
        api.swapSessionExercise(sessionExerciseId, exerciseId, { updateWorkoutTemplate });
        router.back();
      }}
    />
  );
}
