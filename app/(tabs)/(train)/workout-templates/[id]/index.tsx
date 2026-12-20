import { useLocalSearchParams } from "expo-router";
import { useAppData } from "../../../../../src/components/AppDataProvider";
import { WorkoutTemplateEditor } from "../../../../../src/components/WorkoutTemplateEditor";
import { EmptyState } from "../../../../../src/components/ui/EmptyState";
import { Screen } from "../../../../../src/components/ui/Screen";

/** @public Consumed by expo-router. */
export default function EditWorkoutTemplateRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const template = useAppData().getWorkoutTemplate(id);
  if (!template)
    return (
      <Screen>
        <EmptyState title="Workout Template not found." />
      </Screen>
    );
  return <WorkoutTemplateEditor template={template} />;
}
