import { useState } from "react";
import { Modal, Text } from "react-native";
import type { ExerciseMapping } from "../data/imports";
import { useAppData } from "./AppDataProvider";
import { ExerciseSearch } from "./ExerciseSearch";
import { ReportableView } from "./ReportableView";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";

const SOURCE_NAMES: Record<ExerciseMapping["source"], string> = { lyfta: "Lyfta" };

/** The remembered Exercise Mappings; each can be pointed at another Exercise. */
export function ExerciseMappingsScreen() {
  const api = useAppData();
  const [changing, setChanging] = useState<ExerciseMapping | null>(null);
  const mappings = api.listExerciseMappings();
  const close = () => setChanging(null);

  return (
    <Screen>
      {mappings.length === 0 ? (
        <EmptyState
          icon="swap-horizontal"
          title="No Exercise Mappings yet"
          message="They are remembered when you review names after an import."
        />
      ) : (
        <>
          <Text className="font-body text-body text-text-muted">
            A change applies to later imports. Sessions already imported keep their Exercise.
          </Text>
          <Card>
            {mappings.map((mapping) => (
              <ListRow
                key={`${mapping.source} ${mapping.name}`}
                title={mapping.name}
                subtitle={`${SOURCE_NAMES[mapping.source]} · ${mapping.exerciseName ?? "Exercise no longer exists"}`}
                accessibilityLabel={`Change ${mapping.name}`}
                onPress={() => setChanging(mapping)}
              />
            ))}
          </Card>
        </>
      )}
      {changing && (
        <Modal visible animationType="slide" onRequestClose={close}>
          <ReportableView source={["exercise-mappings", "search"]}>
            <ExerciseSearch
              title={`Exercise for ${changing.name}`}
              onPick={(exercise) => {
                api.rememberExerciseMapping(changing.source, changing.name, exercise.id);
                close();
              }}
              onCancel={close}
            />
          </ReportableView>
        </Modal>
      )}
    </Screen>
  );
}
