import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Text, View } from "react-native";
import type { Exercise } from "../data/api";
import type { CardioLog } from "../data/sessions";
import { cardioLogProblems, INTENSITIES, TALK_TEST, type Intensity } from "../domain/cardio-log";
import { cardioChoices } from "../domain/exercise-library";
import { displayToKm, distanceUnitFor, kmToDisplay, typedNumber, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { ExerciseThumb } from "./ExercisePhoto";
import { ExplainedHeader } from "./ExplainedHeader";
import { LeaveGuard } from "./LeaveGuard";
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

/** What is typed for a Cardio Log, as it was recorded. */
const textsOf = ({ durationSeconds, distanceKm }: CardioLog, unit: WeightUnit) => ({
  minutes: String(hundredths(durationSeconds / 60)),
  distance: distanceKm === null ? "" : String(hundredths(kmToDisplay(distanceKm, unit)) || ""),
});

/**
 * Adds a Cardio Log to a Session, a Workout Template's or freestyle: first what was done, then how long, an optional distance in the
 * user's unit (stored in km) and an intensity, all as they were last time until changed. With
 * `cardioLogId` it changes that one instead, in a finished Session too, and starts at what it says.
 */
export function AddCardioLogScreen({ sessionId, cardioLogId }: { sessionId: string; cardioLogId?: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const distanceUnit = distanceUnitFor(unit);
  const { choices, last } = useMemo(() => {
    const logs = api.listLastCardioLogs();
    const ids = logs.map((log) => log.exerciseId);
    return { choices: cardioChoices(api.listExercises(), ids), last: new Map(logs.map((log) => [log.exerciseId, log])) };
  }, [api]);
  // As it was opened: what is saved is not what is typed.
  const [edited] = useState(() => api.getSession(sessionId)?.cardioLogs.find(({ id }) => id === cardioLogId) ?? null);
  const [shown] = useState(() => edited && textsOf(edited, unit));
  const [exercise, setExercise] = useState<Pick<Exercise, "id" | "name"> | null>(
    edited && { id: edited.exerciseId, name: edited.exerciseName ?? edited.exerciseId },
  );
  const [choosing, setChoosing] = useState(edited === null);
  const [minutes, setMinutes] = useState(shown?.minutes ?? "");
  const [distance, setDistance] = useState(shown?.distance ?? "");
  const [intensity, setIntensity] = useState<Intensity>(edited?.intensity ?? "moderate");
  const saved = useRef(false);
  // The phone's Back goes back one step: to the choice, or from it to the Cardio Log being changed.
  const firstStep = choosing === (edited === null);
  useEffect(() => {
    if (firstStep) return undefined;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      setChoosing(edited === null);
      return true;
    });
    return () => subscription.remove();
  }, [firstStep, edited]);

  if (!api.getSession(sessionId) || (cardioLogId !== undefined && !edited))
    return (
      <Screen>
        <EmptyState title={edited || cardioLogId === undefined ? "Session not found." : "Cardio Log not found."} />
      </Screen>
    );

  const changed =
    edited !== null &&
    (exercise?.id !== edited.exerciseId || minutes !== shown?.minutes || distance !== shown.distance || intensity !== edited.intensity);
  const guard = edited && <LeaveGuard unsaved={changed} saved={saved} />;

  if (choosing || !exercise) {
    const choose = (choice: Exercise) => {
      setExercise(choice);
      setChoosing(false);
      // One put right keeps what was done.
      if (edited) return;
      const before = last.get(choice.id);
      const texts = before && textsOf(before, unit);
      setMinutes(texts?.minutes ?? "");
      setDistance(texts?.distance ?? "");
      setIntensity(before?.intensity ?? "moderate");
    };
    return (
      <Screen>
        {guard}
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
    // Left alone, each stays as saved: reading its rounded text back would change it.
    durationSeconds: edited && minutes === shown?.minutes ? edited.durationSeconds : Math.round(typedNumber(minutes) * 60),
    distanceKm:
      edited && distance === shown?.distance ? edited.distanceKm : distance.trim() === "" ? null : displayToKm(typedNumber(distance), unit),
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
          label={edited ? "Save" : "Add Cardio Log"}
          {...(edited && { name: "Cardio Log" })}
          disabled={problems.length > 0 || (edited !== null && !changed)}
          onPress={() => {
            // A double tap adds one.
            if (saved.current) return;
            saved.current = true;
            if (edited) api.updateCardioLog(edited.id, { ...entry, exerciseId: exercise.id });
            else api.addCardioLog(sessionId, { ...entry, exerciseId: exercise.id });
            router.back();
          }}
        />
      }
    >
      {guard}
      <View className="flex-row items-center gap-3">
        <ExerciseThumb exerciseId={exercise.id} />
        <View className="flex-1">
          <SectionHeader title={exercise.name} />
        </View>
        <RoundButton look="plain" icon="swap-horizontal" accessibilityLabel="Change cardio" onPress={() => setChoosing(true)} />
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
