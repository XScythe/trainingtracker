import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Text, View } from "react-native";
import type { Exercise } from "../data/api";
import { cardioLogProblems, INTENSITIES, TALK_TEST, type Intensity } from "../domain/cardio-log";
import { cardioChoices } from "../domain/exercise-library";
import { displayToKm, distanceUnitFor, kmToDisplay, typedNumber } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { ExerciseThumb } from "./ExercisePhoto";
import { ExplainedHeader } from "./ExplainedHeader";
import { sentence } from "./sessionFormat";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { FigureStepper } from "./ui/FigureStepper";
import { Icon, type IconName } from "./ui/Icon";
import { PressArea } from "./ui/PressArea";
import { RoundButton } from "./ui/RoundButton";
import { Scale } from "./ui/Scale";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/** The library's cardio Exercises by what is done; one of the user's own has a heart. */
const ICONS: Record<string, IconName> = {
  Bicycling: "bike",
  Bicycling_Stationary: "bike-fast",
  Elliptical_Trainer: "ski-cross-country",
  Jogging_Treadmill: "run",
  Prowler_Sprint: "weight-lifter",
  Recumbent_Bike: "bicycle",
  Rope_Jumping: "jump-rope",
  Rowing_Stationary: "rowing",
  Running_Treadmill: "run-fast",
  Skating: "rollerblade",
  Stairmaster: "stairs-up",
  Step_Mill: "stairs",
  Trail_Running_Walking: "hiking",
  Walking_Treadmill: "walk",
};

/** The durations most sessions of cardio last, in minutes. */
const QUICK_MINUTES = [10, 20, 30, 45];
const MINUTE_STEP = 5;

const DISTANCE_STEP = 0.5;

/** How hard, as a gauge: one for every kind of cardio, where a walker would be wrong for a rower. */
const GAUGES: Record<Intensity, IconName> = { easy: "speedometer-slow", moderate: "speedometer-medium", vigorous: "speedometer" };

const hundredths = (value: number) => Math.round(value * 100) / 100;

/**
 * Adds a Cardio Log to a Session, a Workout Template's or freestyle: first what was done, then how long, an optional distance in the
 * user's unit (stored in km) and an intensity, all as they were last time until changed.
 */
export function AddCardioLogScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const distanceUnit = distanceUnitFor(unit);
  const { choices, last } = useMemo(() => {
    const logs = api.listLastCardioLogs();
    const ids = logs.map((log) => log.exerciseId);
    return { choices: cardioChoices(api.listExercises(), ids), last: new Map(logs.map((log) => [log.exerciseId, log])) };
  }, [api]);
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [minutes, setMinutes] = useState("");
  const [distance, setDistance] = useState("");
  const [intensity, setIntensity] = useState<Intensity>("moderate");
  const added = useRef(false);
  const chosen = exercise !== null;
  // The phone's Back goes back one step, to the choice.
  useEffect(() => {
    if (!chosen) return undefined;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      setExercise(null);
      return true;
    });
    return () => subscription.remove();
  }, [chosen]);

  if (!api.getSession(sessionId))
    return (
      <Screen>
        <EmptyState title="Session not found." />
      </Screen>
    );

  if (!exercise) {
    const choose = (choice: Exercise) => {
      const before = last.get(choice.id);
      setExercise(choice);
      setMinutes(before ? String(hundredths(before.durationSeconds / 60)) : "");
      setDistance(before && before.distanceKm !== null ? String(hundredths(kmToDisplay(before.distanceKm, unit)) || "") : "");
      setIntensity(before?.intensity ?? "moderate");
    };
    return (
      <Screen>
        {choices.length === 0 && <EmptyState icon="heart-pulse" title="No cardio Exercises" />}
        <View className="-m-1 flex-row flex-wrap">
          {choices.map((each) => (
            <View key={each.id} className="w-1/3 p-1">
              <PressArea
                testID="cardio-choice"
                accessibilityLabel={each.name}
                className="h-24 items-center justify-center gap-1 rounded-card bg-surface-raised px-1"
                onPress={() => choose(each)}
              >
                <Icon name={ICONS[each.id] ?? "heart-pulse"} size={28} />
                <Text numberOfLines={2} maxFontSizeMultiplier={1.1} className="text-center font-body text-caption text-text">
                  {each.name}
                </Text>
              </PressArea>
            </View>
          ))}
        </View>
      </Screen>
    );
  }

  const entry = {
    durationSeconds: Math.round(typedNumber(minutes) * 60),
    distanceKm: distance.trim() === "" ? null : displayToKm(typedNumber(distance), unit),
    intensity,
  };
  const problems = cardioLogProblems(entry);
  const shownProblems = minutes.trim() === "" ? problems.filter((p) => !p.startsWith("duration")) : problems;
  /** To the next whole step, so that a few presses reach any usual number; another is typed. */
  const stepped = (text: string, by: number, direction: "up" | "down") => {
    const steps = (typedNumber(text) || 0) / by;
    const next = direction === "up" ? Math.floor(steps) + 1 : Math.ceil(steps) - 1;
    return next > 0 ? String(next * by) : null;
  };
  const stepMinutes = (direction: "up" | "down") => setMinutes((text) => stepped(text, MINUTE_STEP, direction) ?? text);
  // A distance is optional: a step below the first one leaves it out again.
  const stepDistance = (direction: "up" | "down") => setDistance((text) => stepped(text, DISTANCE_STEP, direction) ?? "");

  return (
    <Screen
      footer={
        <Button
          variant="primary"
          size="large"
          label="Add Cardio Log"
          disabled={problems.length > 0}
          onPress={() => {
            // A double tap adds one.
            if (added.current) return;
            added.current = true;
            api.addCardioLog(sessionId, { ...entry, exerciseId: exercise.id });
            router.back();
          }}
        />
      }
    >
      <View className="flex-row items-center gap-3">
        <ExerciseThumb exerciseId={exercise.id} />
        <View className="flex-1">
          <SectionHeader title={exercise.name} />
        </View>
        <RoundButton look="plain" icon="swap-horizontal" accessibilityLabel="Change cardio" onPress={() => setExercise(null)} />
      </View>
      <Card>
        <FigureStepper
          label={`Duration (min) ${exercise.name}`}
          unit="min"
          value={minutes}
          onChangeText={setMinutes}
          onStep={stepMinutes}
        />
        <Scale
          tone="chosen"
          label="Duration"
          stages={QUICK_MINUTES.map((quick) => ({ value: quick, text: String(quick), accessibilityLabel: `${quick} min` }))}
          selected={typedNumber(minutes)}
          onChoose={(quick) => setMinutes(String(quick))}
        />
        <View className="mt-1 border-t border-border pt-4">
          <FigureStepper
            size="small"
            label={`Distance (${distanceUnit})`}
            unit={distanceUnit}
            value={distance}
            onChangeText={setDistance}
            onStep={stepDistance}
          />
        </View>
      </Card>
      <Card>
        <ExplainedHeader title="Intensity" about="intensity">
          {INTENSITIES.map((value) => (
            <Text key={value} className="font-body text-body text-text">{`${sentence(value)}: ${TALK_TEST[value]}`}</Text>
          ))}
        </ExplainedHeader>
        <Scale
          tone="chosen"
          stages={INTENSITIES.map((value) => ({
            value,
            icon: GAUGES[value],
            text: sentence(value),
            accessibilityLabel: sentence(value),
          }))}
          selected={intensity}
          onChoose={setIntensity}
        />
      </Card>
      {shownProblems.map((problem) => (
        <Text key={problem} className="font-body text-caption text-danger">
          {problem.replace(/ km$/, ` ${distanceUnit}`)}
        </Text>
      ))}
    </Screen>
  );
}
