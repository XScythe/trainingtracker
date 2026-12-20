import { useLocalSearchParams, useRouter } from "expo-router";
import { useAppData } from "../../../../../src/components/AppDataProvider";
import { ExerciseEditor } from "../../../../../src/components/ExerciseEditor";
import { EmptyState } from "../../../../../src/components/ui/EmptyState";
import { Screen } from "../../../../../src/components/ui/Screen";

/** @public Consumed by expo-router. */
export default function EditExerciseRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const api = useAppData();
  const router = useRouter();
  const exercise = api.getExercise(id);
  if (!exercise)
    return (
      <Screen>
        <EmptyState title="Exercise not found." />
      </Screen>
    );
  return (
    <ExerciseEditor
      initial={exercise}
      withPhoto={exercise.custom}
      submitLabel="Save"
      onSubmit={({ photoUri, ...metadata }) => {
        api.updateExercise(exercise.id, metadata);
        if (exercise.custom && photoUri !== exercise.photoUri) api.setExercisePhoto(exercise.id, photoUri);
        router.back();
      }}
    />
  );
}
