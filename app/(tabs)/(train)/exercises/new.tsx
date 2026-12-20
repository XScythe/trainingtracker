import { useRouter } from "expo-router";
import { useAppData } from "../../../../src/components/AppDataProvider";
import { blankExercise, ExerciseEditor } from "../../../../src/components/ExerciseEditor";

/** @public Consumed by expo-router. */
export default function NewCustomExerciseRoute() {
  const api = useAppData();
  const router = useRouter();
  return (
    <ExerciseEditor
      initial={blankExercise}
      withPhoto
      submitLabel="Create Custom Exercise"
      onSubmit={(input) => {
        const created = api.createCustomExercise(input);
        router.replace({ pathname: "/exercises/[id]", params: { id: created.id } });
      }}
    />
  );
}
