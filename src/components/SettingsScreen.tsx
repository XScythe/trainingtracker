import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { REST_ADJUSTMENT_SECONDS } from "../domain/rest-timer";
import { WEIGHT_UNITS } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { GoalProfileChoice, TrainingExperienceChoice } from "./GoalChoices";
import { restText } from "./SetPrescriptionForm";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/**
 * The app's settings: units, Goal Profile, Training Experience, the default rest and importing.
 * Each setting is saved as it is changed.
 */
export function SettingsScreen() {
  const api = useAppData();
  const router = useRouter();
  const [unit, setUnit] = useState(() => api.getWeightUnit() ?? "kg");
  const [goal, setGoal] = useState(() => api.getGoalProfile());
  const [experience, setExperience] = useState(() => api.getTrainingExperience());
  const [rest, setRest] = useState(() => api.getDefaultRestSeconds());
  const change = (seconds: number) => {
    const next = Math.max(0, rest + seconds);
    api.setDefaultRestSeconds(next);
    setRest(next);
  };

  return (
    <Screen>
      <Card>
        <SectionHeader title="Units" />
        <View accessibilityRole="radiogroup" className="flex-row gap-2">
          {WEIGHT_UNITS.map((option) => (
            <Chip
              key={option}
              label={option}
              selected={option === unit}
              onPress={() => {
                api.setWeightUnit(option);
                setUnit(option);
              }}
            />
          ))}
        </View>
      </Card>
      <Card>
        <SectionHeader title="Goal Profile" />
        <GoalProfileChoice
          selected={goal}
          onChoose={(chosen) => {
            api.setGoalProfile(chosen);
            setGoal(chosen);
          }}
        />
      </Card>
      <Card>
        <SectionHeader title="Training Experience" />
        <TrainingExperienceChoice
          selected={experience}
          onChoose={(chosen) => {
            api.setTrainingExperience(chosen);
            setExperience(chosen);
          }}
        />
      </Card>
      <Card>
        <Text testID="default-rest" className="font-display text-heading text-text">
          {`Default rest ${restText(rest)}`}
        </Text>
        <Text className="font-body text-caption text-text-muted">
          Rest after a set of an Exercise without a Set Prescription. 0:00 starts no Rest Timer.
        </Text>
        <View testID="default-rest-controls" className="flex-row flex-wrap gap-2">
          <Button label="Subtract 15 seconds" name="from the default rest" onPress={() => change(-REST_ADJUSTMENT_SECONDS)} />
          <Button label="Add 15 seconds" name="to the default rest" onPress={() => change(REST_ADJUSTMENT_SECONDS)} />
        </View>
      </Card>
      <Card>
        <ListRow icon="file-upload-outline" title="Import from Lyfta" onPress={() => router.push("/import")} />
      </Card>
    </Screen>
  );
}
