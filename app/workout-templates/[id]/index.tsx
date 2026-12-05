import { useLocalSearchParams } from "expo-router";
import { Text } from "react-native";
import { useAppData } from "../../../src/components/AppDataProvider";
import { WorkoutTemplateEditor } from "../../../src/components/WorkoutTemplateEditor";

/** @public Consumed by expo-router. */
export default function EditWorkoutTemplateRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const template = useAppData().getWorkoutTemplate(id);
  if (!template) return <Text className="p-6">Workout Template not found.</Text>;
  return <WorkoutTemplateEditor template={template} />;
}
