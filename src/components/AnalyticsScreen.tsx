import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { formatDuration } from "../domain/cardio-log";
import { trendWeight } from "../domain/trend-weight";
import { formatWeight, kg } from "../domain/units";
import { MUSCLE_WEIGHTS, weeklyAnalytics, type ExerciseVolume, type TrainingWeek } from "../domain/weekly-analytics";
import { useAppData } from "./AppDataProvider";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { ExerciseProgress } from "./ExerciseProgress";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { NumberDisplay } from "./ui/NumberDisplay";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { TargetSources } from "./TargetSources";
import { RateTarget, WeeklyChange } from "./WeeklyChange";

const VIEWS = ["Hard Sets", "Volume", "Per Exercise", "Cardio"] as const;

type AnalyticsView = (typeof VIEWS)[number];

const dayOf = (week: TrainingWeek) => new Date(week.weekStart).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** `index` 0 is this week. */
const weekName = (week: TrainingWeek, index: number) => (index === 0 ? "This week" : `Week of ${dayOf(week)}`);

/** A label with its number, and under the label how it stands against the Goal Profile's range, if it has one. */
function Figure({
  testID,
  label,
  value,
  unit,
  against,
}: {
  testID: string;
  label: string;
  value: string;
  unit?: string | undefined;
  against?: string | undefined;
}) {
  const figure = `${label}: ${unit ? `${value} ${unit}` : value}`;
  return (
    <View testID={testID} accessible accessibilityLabel={against ? `${figure}. ${against}` : figure}>
      <ListRow title={label} subtitle={against} trailing={<NumberDisplay value={value} unit={unit} size="title" />} />
    </View>
  );
}

const minutesText = (minutes: number) => formatDuration(Math.round(minutes * 60));

function Note({ children }: { children: string }) {
  return <Text className="font-body text-caption text-text-muted">{children}</Text>;
}

/**
 * The Trend Weight against the Goal Profile's target weekly change, then Hard Sets per muscle, volume per week and per
 * Exercise, and cardio minutes, over the last 12 weeks; an Exercise opens to its volume by week, its Estimated 1RM and its
 * Personal Records. Hard Sets and cardio stand against the Goal Profile's ranges, each counted as its range counts them.
 */
export function AnalyticsScreen() {
  const api = useAppData();
  const unit = api.getWeightUnit() ?? "kg";
  const read = useCallback(() => {
    // Excluded Exercises too: excluding one does not undo the sets it was performed with.
    const exercises = new Map([...api.listExercises(), ...api.listExercises({ excluded: true })].map((e) => [e.id, e]));
    return {
      exerciseById: exercises,
      muscles: api.getExerciseFilterOptions().muscles,
      targets: api.getActiveTargets(),
      trend: trendWeight(api.listWeighIns()),
      // Body weight is unknown until Weigh-ins exist, so bodyweight volume counts the added load only.
      ...weeklyAnalytics(api.listSessions(), (id) => exercises.get(id) ?? null, Date.now(), null),
    };
  }, [api]);
  const [data, setData] = useState(read);
  useFocusEffect(useCallback(() => setData(read()), [read]));
  const [view, setView] = useState<AnalyticsView>("Hard Sets");
  const [weekIndex, setWeekIndex] = useState(0);
  const [openSeries, setOpenSeries] = useState<string | null>(null);
  const { weeks, exercises, exerciseById, muscles, targets, trend } = data;

  const week = weeks[weekIndex];
  if (week === undefined) return <Screen>{null}</Screen>;
  const trained = new Set(week.hardSets.map((m) => m.muscle));
  // Every muscle is listed, so one that got nothing shows as 0 rather than going unnoticed.
  const hardSets = [...week.hardSets, ...muscles.filter((m) => !trained.has(m)).map((muscle) => ({ muscle, sets: 0, primeMoverSets: 0 }))];
  const setsRange = targets && `${targets.hardSetsPerMusclePerWeek.min}–${targets.hardSetsPerMusclePerWeek.max}`;
  const cardioRange = targets && `${targets.cardioMinutesPerWeek.min}–${targets.cardioMinutesPerWeek.max} min`;
  const healthMinimum = targets?.cardioMinutesPerWeek.healthMinimum;

  const seriesName = (series: ExerciseVolume) => {
    const name = series.exerciseName ?? series.exerciseId;
    return exercises.some((e) => e !== series && e.exerciseId === series.exerciseId)
      ? `${name} · ${LOAD_TYPE_LABELS[series.loadType]}`
      : name;
  };

  return (
    <Screen>
      {targets && (
        <Card>
          <SectionHeader title="Trend Weight" />
          {trend.length > 0 ? (
            <WeeklyChange trend={trend} targets={targets} unit={unit} />
          ) : (
            <>
              <Text className="font-body text-body text-text-muted">No Weigh-ins yet. Record one on Body.</Text>
              <RateTarget targets={targets} />
            </>
          )}
        </Card>
      )}
      <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Chip key={v} label={v} selected={v === view} onPress={() => setView(v)} />
        ))}
      </View>
      {view === "Hard Sets" && (
        <>
          <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
            {weeks.map((w, i) => (
              <Chip
                key={w.weekStart}
                label={i === 0 ? "This week" : dayOf(w)}
                name={i === 0 ? undefined : "week"}
                selected={i === weekIndex}
                onPress={() => setWeekIndex(i)}
              />
            ))}
          </View>
          <Card>
            <SectionHeader title={`Hard Sets · ${weekName(week, weekIndex)}`} />
            <Note>
              {`Working, drop and failure sets, Monday to Sunday. A primary muscle counts ${MUSCLE_WEIGHTS.primary}, a secondary muscle ${MUSCLE_WEIGHTS.secondary}; one side of a unilateral set counts half.`}
            </Note>
            {targets && (
              <View className="gap-1">
                <Note>
                  {`${targets.goalProfile} target: ${setsRange} prime-mover sets per muscle per week. A prime-mover set counts only for the muscles it trains as primary ones.`}
                </Note>
                <TargetSources {...targets.hardSetsPerMusclePerWeek} />
              </View>
            )}
            {hardSets.map(({ muscle, sets, primeMoverSets }) => (
              <Figure
                key={muscle}
                testID="muscle-hard-sets"
                label={muscle}
                value={String(sets)}
                against={targets ? `Prime-mover sets: ${primeMoverSets} · target ${setsRange}` : undefined}
              />
            ))}
          </Card>
        </>
      )}
      {view === "Volume" && (
        <Card>
          <SectionHeader title="Total volume per week" />
          <Note>Load × reps of Hard Sets. Bodyweight Exercises count their added load only, assisted ones nothing.</Note>
          {weeks.map((w, i) => (
            <Figure key={w.weekStart} testID="week-volume" label={weekName(w, i)} value={formatWeight(w.volumeKg, unit)} unit={unit} />
          ))}
        </Card>
      )}
      {view === "Per Exercise" && (
        // Not in a Card: an opened Exercise's progress has Cards of its own.
        <View className="gap-2">
          <SectionHeader title="Volume per Exercise" />
          {exercises.length === 0 && <EmptyState icon="chart-bar" title="No volume in the last 12 weeks" />}
          {exercises.map((series) => {
            const key = `${series.exerciseId}:${series.loadType}`;
            const exercise = exerciseById.get(series.exerciseId);
            return (
              <View key={key}>
                <ListRow
                  title={seriesName(series)}
                  subtitle="Total over 12 weeks"
                  // The row's own name hides what is inside it from a screen reader, so the total is part of the name.
                  name={`${formatWeight(series.totalKg, unit)} ${unit} over 12 weeks`}
                  trailing={
                    <View testID="exercise-total">
                      <NumberDisplay value={formatWeight(series.totalKg, unit)} unit={unit} size="title" />
                    </View>
                  }
                  onPress={() => setOpenSeries(openSeries === key ? null : key)}
                />
                {openSeries === key && (
                  <>
                    {exercise && <ExerciseProgress exercise={exercise} />}
                    {weeks.map((w, i) => (
                      <Figure
                        key={w.weekStart}
                        testID="exercise-week-volume"
                        label={weekName(w, i)}
                        value={formatWeight(series.weeklyKg[i] ?? kg(0), unit)}
                        unit={unit}
                      />
                    ))}
                  </>
                )}
              </View>
            );
          })}
        </View>
      )}
      {view === "Cardio" && (
        <Card>
          <SectionHeader title="Cardio minutes per week" />
          {targets && (
            <View className="gap-1">
              <Note>
                {`${targets.goalProfile} target: ${cardioRange} of moderate cardio per week. A moderate minute counts once, a vigorous one twice, an easy one not at all.`}
              </Note>
              <TargetSources {...targets.cardioMinutesPerWeek} />
            </View>
          )}
          {healthMinimum && (
            <View className="gap-1">
              <Note>{`Health guideline: at least ${healthMinimum.minutes} min a week.`}</Note>
              <TargetSources citations={healthMinimum.citations} note={null} />
            </View>
          )}
          {weeks.map((w, i) => {
            const [minutes = "", min] = minutesText(w.cardioMinutes).split(" ");
            return (
              <Figure
                key={w.weekStart}
                testID="week-cardio"
                label={weekName(w, i)}
                value={minutes}
                unit={min}
                against={targets ? `Moderate-equivalent: ${minutesText(w.moderateCardioMinutes)} · target ${cardioRange}` : undefined}
              />
            );
          })}
        </Card>
      )}
    </Screen>
  );
}
