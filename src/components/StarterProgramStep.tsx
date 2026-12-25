import { useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import type { Program } from "../data/api";
import { TRAINING_DAYS, type TrainingDays } from "../domain/starter-program";
import { useAppData } from "./AppDataProvider";
import { ReportableView } from "./ReportableView";
import { ExerciseThumb } from "./ExercisePhoto";
import { prescriptionSummary } from "./SetPrescriptionForm";
import { BottomSheet } from "./ui/BottomSheet";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/** "calves", "biceps or calves", "lats, biceps or calves". */
const either = (names: readonly string[]) => [names.slice(0, -1).join(", "), names.at(-1)].filter(Boolean).join(" or ");

/** Onboarding's last step: a suggested Starter Program, to accept, to edit or to skip. */
export function StarterProgramStep({ onDone }: { onDone: (programToEdit?: Program["id"]) => void }) {
  const api = useAppData();
  const [trainingDays, setTrainingDays] = useState<TrainingDays>(3);
  const [choosingDays, setChoosingDays] = useState(false);
  const program = useMemo(() => api.suggestStarterProgram(trainingDays), [api, trainingDays]);
  const unit = api.getWeightUnit() ?? "kg";
  const made = useRef(false);
  /** Makes the Program once, however often a button is tapped. */
  const make = (then: (program: Program) => void) => {
    if (made.current) return;
    made.current = true;
    then(api.createStarterProgram(trainingDays));
  };

  return (
    <ReportableView source={["first-run", "starter-program"]}>
      <Screen
        footer={
          <>
            <Button variant="primary" size="large" label="Accept" onPress={() => make(() => onDone())} />
            <View className="flex-row gap-2">
              <View className="flex-1">
                <Button label="Edit" onPress={() => make(({ id }) => onDone(id))} />
              </View>
              <View className="flex-1">
                <Button label="Skip" onPress={() => onDone()} />
              </View>
            </View>
          </>
        }
      >
        <SectionHeader variant="title" align="center" title="Starter Program" />
        <Text className="text-center font-body text-body text-text-muted">{`${program.goalProfile} · ${api.getTrainingExperience()}`}</Text>
        <ListRow
          title="Training days per week"
          accessibilityLabel={`Training days per week: ${trainingDays}`}
          trailing={<Text className="font-strong text-body text-text">{trainingDays}</Text>}
          onPress={() => setChoosingDays(true)}
        />
        {choosingDays && (
          <BottomSheet title="Training days per week" onClose={() => setChoosingDays(false)}>
            <View accessibilityRole="radiogroup">
              {TRAINING_DAYS.map((days) => (
                <ListRow
                  key={days}
                  title={`${days} days per week`}
                  selected={days === trainingDays}
                  onPress={() => {
                    setTrainingDays(days);
                    setChoosingDays(false);
                  }}
                />
              ))}
            </View>
          </BottomSheet>
        )}
        {program.missingMuscles.length > 0 && (
          <Text className="font-body text-body text-warning">{`No Exercise for ${either(program.missingMuscles)} with this Gym Profile. Choose Edit to add your own.`}</Text>
        )}
        {program.workoutTemplates.map((template) => (
          <Card key={template.name}>
            <SectionHeader title={template.name} />
            {template.slots.map((slot) => (
              <ListRow
                key={slot.exerciseId}
                leading={<ExerciseThumb exerciseId={slot.exerciseId} />}
                title={slot.exerciseName}
                subtitle={prescriptionSummary({ ...slot.prescription, loadType: slot.loadType, prescribedFor: slot.loadType }, unit)}
              />
            ))}
          </Card>
        ))}
      </Screen>
    </ReportableView>
  );
}
