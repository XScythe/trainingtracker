import { useLocalSearchParams, useRouter } from "expo-router";
import { useAppData } from "../../../../../src/components/AppDataProvider";
import { ExercisePicker } from "../../../../../src/components/ExercisePicker";
import { liveSessionOf } from "../../../../../src/components/session/liveSessionModule";

/** @public Consumed by expo-router. Picks Exercises to add to a Session as you go. */
export default function AddSessionExerciseRoute() {
  const { id, go } = useLocalSearchParams<{ id: string; go?: string }>();
  const api = useAppData();
  const router = useRouter();
  return (
    <ExercisePicker
      here={api.getSession(id)?.exercises.map((e) => e.exerciseId) ?? []}
      onPick={(exerciseIds) => {
        const freestyle = api.getSession(id)?.workoutTemplateId === null;
        // Of several, the first picked is the one to do next.
        for (const [i, exerciseId] of exerciseIds.entries())
          liveSessionOf(api, id).addExercise(exerciseId, { go: i === 0 && (freestyle || go !== undefined) });
        router.back();
      }}
    />
  );
}
