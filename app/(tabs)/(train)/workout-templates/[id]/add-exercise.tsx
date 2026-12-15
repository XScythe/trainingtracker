import { useLocalSearchParams, useRouter } from "expo-router";
import { useAppData } from "../../../../../src/components/AppDataProvider";
import { ExercisePicker } from "../../../../../src/components/ExercisePicker";

/**
 * @public Consumed by expo-router. Picks the Exercise for a new Exercise Slot. It is its own screen, so
 * the header's Back and Android's system Back both return to the Workout Template.
 */
export default function AddExerciseRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const api = useAppData();
  const router = useRouter();
  return (
    <ExercisePicker
      onPick={(exerciseId) => {
        api.addExerciseSlot(id, exerciseId);
        router.back();
      }}
    />
  );
}
