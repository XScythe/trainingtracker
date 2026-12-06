import { useLocalSearchParams, useRouter } from "expo-router";
import { useAppData } from "../../../src/components/AppDataProvider";
import { ExercisePicker } from "../../../src/components/ExercisePicker";

/** @public Consumed by expo-router. Picks an Exercise to add to a Session as you go. */
export default function AddSessionExerciseRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const api = useAppData();
  const router = useRouter();
  return (
    <ExercisePicker
      onCancel={() => router.back()}
      onPick={(exerciseId) => {
        api.addSessionExercise(id, exerciseId);
        router.back();
      }}
    />
  );
}
