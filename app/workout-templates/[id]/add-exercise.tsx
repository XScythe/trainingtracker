import { useLocalSearchParams, useRouter } from "expo-router";
import { useAppData } from "../../../src/components/AppDataProvider";
import { ExercisePicker } from "../../../src/components/ExercisePicker";

/**
 * @public Consumed by expo-router. Picks the Exercise for a new Exercise Slot. It is its own screen, so
 * Cancel, the stack's Back and Android's system Back all return to the Workout Template.
 */
export default function AddExerciseRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const api = useAppData();
  const router = useRouter();
  return (
    <ExercisePicker
      shape="card"
      onCancel={() => router.back()}
      onPick={(exerciseId) => {
        api.addExerciseSlot(id, exerciseId);
        router.back();
      }}
    />
  );
}
