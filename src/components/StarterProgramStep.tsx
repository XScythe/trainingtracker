import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import type { Program } from "../data/api";
import { TRAINING_DAYS, type TrainingDays } from "../domain/starter-program";
import { useAppData } from "./AppDataProvider";
import { ReportableView } from "./ReportableView";
import { prescriptionSummary } from "./SetPrescriptionForm";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/** "calves", "biceps or calves", "lats, biceps or calves". */
const either = (names: readonly string[]) => [names.slice(0, -1).join(", "), names.at(-1)].filter(Boolean).join(" or ");

/** Onboarding's last step: a suggested Starter Program, to accept, to edit or to skip. */
export function StarterProgramStep({ onDone }: { onDone: (programToEdit?: Program["id"]) => void }) {
  const api = useAppData();
  const [trainingDays, setTrainingDays] = useState<TrainingDays>(3);
  const program = useMemo(() => api.suggestStarterProgram(trainingDays), [api, trainingDays]);
  const unit = api.getWeightUnit() ?? "kg";

  return (
    <ReportableView source={["first-run", "starter-program"]}>
      <Screen
        footer={
          <>
            <Button
              variant="primary"
              label="Accept"
              onPress={() => {
                api.createStarterProgram(trainingDays);
                onDone();
              }}
            />
            <View className="flex-row gap-2">
              <View className="flex-1">
                <Button label="Edit" onPress={() => onDone(api.createStarterProgram(trainingDays).id)} />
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
        <View className="gap-2">
          <Text className="text-center font-body text-body text-text">Training days per week</Text>
          <View accessibilityRole="radiogroup" className="flex-row justify-center gap-2">
            {TRAINING_DAYS.map((days) => (
              <Chip
                key={days}
                label={String(days)}
                accessibilityLabel={`${days} days per week`}
                selected={days === trainingDays}
                onPress={() => setTrainingDays(days)}
              />
            ))}
          </View>
        </View>
        {program.missingMuscles.length > 0 && (
          <Text className="font-body text-body text-warning">{`No Exercise for ${either(program.missingMuscles)} with this Gym Profile. Choose Edit to add your own.`}</Text>
        )}
        {program.workoutTemplates.map((template) => (
          <Card key={template.name}>
            <SectionHeader title={template.name} />
            {template.slots.map((slot) => (
              <ListRow
                key={slot.exerciseId}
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
