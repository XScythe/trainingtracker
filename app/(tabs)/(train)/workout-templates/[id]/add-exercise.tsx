import { useLocalSearchParams, useRouter } from "expo-router";
import { useAppData } from "../../../../../src/components/AppDataProvider";
import { ExercisePicker } from "../../../../../src/components/ExercisePicker";

/**
 * @public Consumed by expo-router. Picks the Exercise of a new Exercise Slot, or of several. It is its own screen, so
 * the header's Back and Android's system Back both return to the Workout Template.
 */
export default function AddExerciseRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const api = useAppData();
  const router = useRouter();
  return (
    <ExercisePicker
      here={api.listExerciseSlots(id).map((slot) => slot.exerciseId)}
      onPick={(exerciseIds) => {
        for (const exerciseId of exerciseIds) api.addExerciseSlot(id, exerciseId);
        router.back();
      }}
    />
  );
}
