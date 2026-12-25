import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { ADAPTIVE_REST_RULES } from "../domain/adaptive-rest";
import { REST_ADJUSTMENT_SECONDS, REST_WARNING_SECONDS } from "../domain/rest-timer";
import { WEIGHT_UNITS } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { GoalProfileChoice, TrainingExperienceChoice } from "./GoalChoices";
import { useReportBug } from "./ReportBugMenu";
import { sessionStoreOf } from "./session/sessionStore";
import { restText } from "./SetPrescriptionForm";
import { TargetSources } from "./TargetSources";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { SwitchRow } from "./ui/SwitchRow";

/**
 * The app's settings: units, Goal Profile, Training Experience, the default rest, and the way to Gym Profiles, Backups,
 * importing, Exercise Mappings and reporting a bug. Each setting is saved as it is changed.
 */
export function SettingsScreen() {
  const api = useAppData();
  const router = useRouter();
  const reportBug = useReportBug();
  const [unit, setUnit] = useState(() => api.getWeightUnit() ?? "kg");
  const [goal, setGoal] = useState(() => api.getGoalProfile());
  const [experience, setExperience] = useState(() => api.getTrainingExperience());
  const [rest, setRest] = useState(() => api.getDefaultRestSeconds());
  const [restSettings, setRestSettings] = useState(() => api.getRestSettings());
  // A restored Backup brings its own settings.
  useFocusEffect(
    useCallback(() => {
      setUnit(api.getWeightUnit() ?? "kg");
      setGoal(api.getGoalProfile());
      setExperience(api.getTrainingExperience());
      setRest(api.getDefaultRestSeconds());
      setRestSettings(api.getRestSettings());
    }, [api]),
  );
  const change = (seconds: number) => {
    const next = Math.max(0, rest + seconds);
    api.setDefaultRestSeconds(next);
    setRest(next);
    sessionStoreOf(api).changedElsewhere();
  };
  const changeRest = (changes: Partial<typeof restSettings>) => {
    api.setRestSettings(changes);
    setRestSettings(api.getRestSettings());
    // A rest may be running, and its notification says how it ends.
    sessionStoreOf(api).saved();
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
                if (option === unit) return;
                api.setWeightUnit(option);
                setUnit(option);
                sessionStoreOf(api).unitChanged();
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
        <SectionHeader testID="default-rest" title={`Default rest ${restText(rest)}`} />
        <Text className="font-body text-caption text-text-muted">
          Rest after a set of an Exercise without a Set Prescription. 0:00 starts no Rest Timer.
        </Text>
        <View testID="default-rest-controls" className="flex-row flex-wrap gap-2">
          <Button label="Subtract 15 seconds" name="from the default rest" onPress={() => change(-REST_ADJUSTMENT_SECONDS)} />
          <Button label="Add 15 seconds" name="to the default rest" onPress={() => change(REST_ADJUSTMENT_SECONDS)} />
        </View>
        <SwitchRow
          label="Adapt the rest to each set"
          value={restSettings.adaptRest}
          onValueChange={(adaptRest) => changeRest({ adaptRest })}
        />
        <Text className="font-body text-caption text-text-muted">
          Longer after a set to failure or one with fewer reps than expected, shorter after a warm-up. The Rest Timer says why.
        </Text>
        <TargetSources {...ADAPTIVE_REST_RULES} />
        <SwitchRow
          label="Vibrate at the end of a rest"
          value={restSettings.restVibration}
          onValueChange={(restVibration) => changeRest({ restVibration })}
        />
        <SwitchRow
          label="Play a sound at the end of a rest"
          value={restSettings.restSound}
          onValueChange={(restSound) => changeRest({ restSound })}
        />
        <Text className="font-body text-caption text-text-muted">
          {`A short vibration ${REST_WARNING_SECONDS} seconds before says to get ready.`}
        </Text>
      </Card>
      <Card>
        <ListRow icon="map-marker-outline" title="Gym Profiles" onPress={() => router.push("/gym-profiles")} />
        <ListRow
          icon="content-save-outline"
          title="Backup and export"
          subtitle="Save or restore a Backup, export CSV"
          onPress={() => router.push("/backup")}
        />
        <ListRow icon="file-upload-outline" title="Import from Lyfta" onPress={() => router.push("/import")} />
        <ListRow icon="swap-horizontal" title="Exercise Mappings" onPress={() => router.push("/exercise-mappings")} />
        <ListRow icon="bug-outline" title="Report a bug" onPress={() => void reportBug()} />
      </Card>
    </Screen>
  );
}
