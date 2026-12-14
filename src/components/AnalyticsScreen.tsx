import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { formatDuration } from "../domain/cardio-log";
import { formatWeight, kg } from "../domain/units";
import { MUSCLE_WEIGHTS, weeklyAnalytics, type ExerciseVolume, type TrainingWeek } from "../domain/weekly-analytics";
import { useAppData } from "./AppDataProvider";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { NumberDisplay } from "./ui/NumberDisplay";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

const VIEWS = ["Hard Sets", "Volume", "Per Exercise", "Cardio"] as const;

type AnalyticsView = (typeof VIEWS)[number];

const dayOf = (week: TrainingWeek) => new Date(week.weekStart).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** `index` 0 is this week. */
const weekName = (week: TrainingWeek, index: number) => (index === 0 ? "This week" : `Week of ${dayOf(week)}`);

/** A label with its number. A Goal Profile's range or target for it goes in the row's `subtitle`, once Goal Profiles are chosen. */
function Figure({ testID, label, value, unit }: { testID: string; label: string; value: string; unit?: string | undefined }) {
  return (
    <View testID={testID} accessible accessibilityLabel={`${label}: ${unit ? `${value} ${unit}` : value}`}>
      <ListRow title={label} trailing={<NumberDisplay value={value} unit={unit} size="title" />} />
    </View>
  );
}

function Note({ children }: { children: string }) {
  return <Text className="font-body text-caption text-text-muted">{children}</Text>;
}

/** Hard Sets per muscle, volume per week and per Exercise, and cardio minutes, over the last 12 weeks. */
export function AnalyticsScreen() {
  const api = useAppData();
  const unit = api.getWeightUnit() ?? "kg";
  const read = useCallback(() => {
    // Excluded Exercises too: excluding one does not undo the sets it was performed with.
    const exercises = new Map([...api.listExercises(), ...api.listExercises({ excluded: true })].map((e) => [e.id, e]));
    return {
      muscles: api.getExerciseFilterOptions().muscles,
      // Body weight is unknown until Weigh-ins exist, so bodyweight volume counts the added load only.
      ...weeklyAnalytics(api.listSessions(), (id) => exercises.get(id) ?? null, Date.now(), null),
    };
  }, [api]);
  const [data, setData] = useState(read);
  useFocusEffect(useCallback(() => setData(read()), [read]));
  const [view, setView] = useState<AnalyticsView>("Hard Sets");
  const [weekIndex, setWeekIndex] = useState(0);
  const [openSeries, setOpenSeries] = useState<string | null>(null);
  const { weeks, exercises, muscles } = data;

  const week = weeks[weekIndex];
  if (week === undefined) return <Screen>{null}</Screen>;
  const trained = new Set(week.hardSets.map((m) => m.muscle));
  // Every muscle is listed, so one that got nothing shows as 0 rather than going unnoticed.
  const hardSets = [...week.hardSets, ...muscles.filter((m) => !trained.has(m)).map((muscle) => ({ muscle, sets: 0 }))];

  const seriesName = (series: ExerciseVolume) => {
    const name = series.exerciseName ?? series.exerciseId;
    return exercises.some((e) => e !== series && e.exerciseId === series.exerciseId)
      ? `${name} · ${LOAD_TYPE_LABELS[series.loadType]}`
      : name;
  };

  return (
    <Screen>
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
            {hardSets.map(({ muscle, sets }) => (
              <Figure key={muscle} testID="muscle-hard-sets" label={muscle} value={String(sets)} />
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
        <Card>
          <SectionHeader title="Volume per Exercise" />
          {exercises.length === 0 && <EmptyState icon="chart-bar" title="No volume in the last 12 weeks" />}
          {exercises.map((series) => {
            const key = `${series.exerciseId}:${series.loadType}`;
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
                {openSeries === key &&
                  weeks.map((w, i) => (
                    <Figure
                      key={w.weekStart}
                      testID="exercise-week-volume"
                      label={weekName(w, i)}
                      value={formatWeight(series.weeklyKg[i] ?? kg(0), unit)}
                      unit={unit}
                    />
                  ))}
              </View>
            );
          })}
        </Card>
      )}
      {view === "Cardio" && (
        <Card>
          <SectionHeader title="Cardio minutes per week" />
          {weeks.map((w, i) => {
            const [minutes = "", min] = formatDuration(Math.round(w.cardioMinutes * 60)).split(" ");
            return <Figure key={w.weekStart} testID="week-cardio" label={weekName(w, i)} value={minutes} unit={min} />;
          })}
        </Card>
      )}
    </Screen>
  );
}
