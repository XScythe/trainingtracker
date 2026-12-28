import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { FIRST_WEEKDAYS, WEEKDAYS } from "../domain/training-days";
import { WEIGHT_UNITS } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { experienceIcon, experienceLabel, TrainingExperienceChoice } from "./GoalChoices";
import { GoalProfileRow } from "./GoalProfileRow";
import { useReportBugBeforeSettings } from "./ReportBugMenu";
import { RestRow } from "./RestRow";
import { sessionStoreOf } from "./session/sessionStore";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { ListRow } from "./ui/ListRow";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { SwitchRow } from "./ui/SwitchRow";
import { ValueRow } from "./ValueRow";

/**
 * The app's settings, a row each that says what is chosen, in three groups: what the training is measured by, the rest between sets, and
 * the data. Each is saved as it is changed.
 */
export function SettingsScreen() {
  const api = useAppData();
  const router = useRouter();
  const reportBug = useReportBugBeforeSettings();
  const [unit, setUnit] = useState(() => api.getWeightUnit() ?? "kg");
  const [firstWeekday, setFirstWeekday] = useState(() => api.getFirstWeekday());
  const [goal, setGoal] = useState(() => api.getGoalProfile());
  const [experience, setExperience] = useState(() => api.getTrainingExperience());
  const [rest, setRest] = useState(() => api.getDefaultRestSeconds());
  const [gym, setGym] = useState(() => api.getActiveGymProfile()?.name);
  const [restSettings, setRestSettings] = useState(() => api.getRestSettings());
  // A restored Backup brings its own settings.
  useFocusEffect(
    useCallback(() => {
      setUnit(api.getWeightUnit() ?? "kg");
      setFirstWeekday(api.getFirstWeekday());
      setGoal(api.getGoalProfile());
      setExperience(api.getTrainingExperience());
      setRest(api.getDefaultRestSeconds());
      setRestSettings(api.getRestSettings());
      setGym(api.getActiveGymProfile()?.name);
    }, [api]),
  );
  const changeRest = (changes: Partial<typeof restSettings>) => {
    api.setRestSettings(changes);
    setRestSettings(api.getRestSettings());
    // A rest may be running, and its notification says how it ends.
    sessionStoreOf(api).saved();
  };

  return (
    <Screen>
      <Card>
        <SectionHeader title="Training" />
        <ListRow
          icon={unit === "lb" ? "weight-pound" : "weight-kilogram"}
          title="Units"
          trailing={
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
          }
        />
        <ValueRow icon="calendar-week" title="Week starts" value={WEEKDAYS[firstWeekday]}>
          {(close) =>
            FIRST_WEEKDAYS.map((day) => (
              <ListRow
                key={day}
                title={WEEKDAYS[day]}
                selected={day === firstWeekday}
                onPress={() => {
                  close();
                  api.setFirstWeekday(day);
                  setFirstWeekday(day);
                }}
              />
            ))
          }
        </ValueRow>
        <GoalProfileRow
          value={goal}
          onChange={(chosen) => {
            api.setGoalProfile(chosen);
            setGoal(chosen);
          }}
        />
        <ValueRow
          icon={experienceIcon(experience ?? "beginner")}
          title="Training Experience"
          value={experience ? experienceLabel(experience) : "Not chosen"}
        >
          {(close) => (
            <TrainingExperienceChoice
              selected={experience}
              onChoose={(chosen) => {
                close();
                api.setTrainingExperience(chosen);
                setExperience(chosen);
              }}
            />
          )}
        </ValueRow>
        <ListRow icon="map-marker-outline" title="Gym Profiles" subtitle={gym} onPress={() => router.push("/gym-profiles")} />
      </Card>
      <Card>
        <SectionHeader title="Rest between sets" />
        <RestRow
          icon="timer-outline"
          title="Default rest"
          value={rest}
          saved={rest}
          onChange={(seconds) => {
            api.setDefaultRestSeconds(seconds);
            setRest(seconds);
            sessionStoreOf(api).changedElsewhere();
          }}
        />
        <SwitchRow
          icon="timer-cog-outline"
          label="Adapt to each set"
          accessibilityLabel="Adapt the rest to each set"
          value={restSettings.adaptRest}
          onValueChange={(adaptRest) => changeRest({ adaptRest })}
        />
        <SwitchRow
          icon="vibrate"
          label="Vibrate at the end"
          accessibilityLabel="Vibrate at the end of a rest"
          value={restSettings.restVibration}
          onValueChange={(restVibration) => changeRest({ restVibration })}
        />
        <SwitchRow
          icon="volume-high"
          label="Sound at the end"
          accessibilityLabel="Play a sound at the end of a rest"
          value={restSettings.restSound}
          onValueChange={(restSound) => changeRest({ restSound })}
        />
      </Card>
      <Card>
        <SectionHeader title="Data" />
        <ListRow icon="content-save-outline" title="Backup and export" onPress={() => router.push("/backup")} />
        <ListRow icon="file-import-outline" title="Import from Lyfta" onPress={() => router.push("/import")} />
        <ListRow icon="file-link-outline" title="Exercise Mappings" onPress={() => router.push("/exercise-mappings")} />
        <ListRow icon="bug-outline" title="Report a bug" onPress={() => void reportBug()} />
      </Card>
    </Screen>
  );
}
