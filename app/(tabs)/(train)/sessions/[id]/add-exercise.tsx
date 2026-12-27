import { useLocalSearchParams, useRouter } from "expo-router";
import { useAppData } from "../../../../../src/components/AppDataProvider";
import { ExercisePicker } from "../../../../../src/components/ExercisePicker";

/** @public Consumed by expo-router. Picks Exercises to add to a Session as you go. */
export default function AddSessionExerciseRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const api = useAppData();
  const router = useRouter();
  return (
    <ExercisePicker
      here={api.getSession(id)?.exercises.map((e) => e.exerciseId) ?? []}
      onPick={(exerciseIds) => {
        for (const exerciseId of exerciseIds) api.addSessionExercise(id, exerciseId);
        router.back();
      }}
    />
  );
}
