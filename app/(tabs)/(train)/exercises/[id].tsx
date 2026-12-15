import { useLocalSearchParams } from "expo-router";
import { ExerciseDetailScreen } from "../../../../src/components/ExerciseDetailScreen";

/** @public Consumed by expo-router. */
export default function ExerciseDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ExerciseDetailScreen exerciseId={id} />;
}
