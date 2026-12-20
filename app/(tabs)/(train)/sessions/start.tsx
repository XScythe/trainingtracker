import { useLocalSearchParams } from "expo-router";
import { SessionStart } from "../../../../src/components/SessionStart";

/** @public Consumed by expo-router. Without `workoutTemplateId`, starts a freestyle Session. */
export default function StartSessionRoute() {
  const { workoutTemplateId } = useLocalSearchParams<{ workoutTemplateId?: string }>();
  return <SessionStart workoutTemplateId={workoutTemplateId ?? null} />;
}
