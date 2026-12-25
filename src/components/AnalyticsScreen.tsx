import { useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { weekInsights } from "../domain/best-practice-checks";
import { formatDuration } from "../domain/cardio-log";
import { recordedKinds, type RecordedKind } from "../domain/personal-records";
import { trendWeight } from "../domain/trend-weight";
import { formatWeight, kg, type Kg } from "../domain/units";
import { MUSCLE_WEIGHTS, weeklyAnalytics, type ExerciseVolume, type TrainingWeek } from "../domain/weekly-analytics";
import { weeklyReview } from "../domain/weekly-review";
import { cardioFigure, sentence } from "./sessionFormat";
import { useAppData } from "./AppDataProvider";
import { DeloadSuggestion } from "./DeloadSuggestion";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { ExplainedHeader } from "./ExplainedHeader";
import { ExerciseProgress } from "./ExerciseProgress";
import { ExerciseThumb } from "./ExercisePhoto";
import { Insights } from "./Insights";
import { BarRow } from "./ui/BarRow";
import { Card } from "./ui/Card";
import { Columns, type Column } from "./ui/Columns";
import { Chip } from "./ui/Chip";
import { ChipRow } from "./ui/ChipRow";
import { EmptyState } from "./ui/EmptyState";
import { IconHeader } from "./ui/IconHeader";
import { ListRow } from "./ui/ListRow";
import { NumberDisplay } from "./ui/NumberDisplay";
import { RoundButton } from "./ui/RoundButton";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { RateTarget, WeeklyChange } from "./WeeklyChange";
import { useFocusedRead } from "./useFocusedRead";

const VIEWS = ["Overview", "Hard Sets", "Per Exercise", "Volume", "Cardio"] as const;

type AnalyticsView = (typeof VIEWS)[number];

/** An Exercise under one Load Type, as Per Exercise lists it; `volume` is null without volume in the weeks shown. */
interface ProgressRow extends RecordedKind {
  volume: ExerciseVolume | null;
}

const sameKind = (a: RecordedKind, b: RecordedKind) => a.exerciseId === b.exerciseId && a.loadType === b.loadType;

/** The Exercises with volume first, as the weekly view orders them, then every other one with Personal Records, by name. */
function progressRows(volumes: readonly ExerciseVolume[], recorded: readonly RecordedKind[]): ProgressRow[] {
  const nameOf = (kind: RecordedKind) => kind.exerciseName ?? kind.exerciseId;
  const rest = recorded
    .filter((kind) => !volumes.some((v) => sameKind(v, kind)))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)) || a.loadType.localeCompare(b.loadType));
  return [...volumes.map((volume) => ({ ...volume, volume })), ...rest.map((kind) => ({ ...kind, volume: null }))];
}

const dayOf = (week: TrainingWeek) => new Date(week.weekStart).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** `index` 0 is this week. */
const weekName = (week: TrainingWeek, index: number) => (index === 0 ? "This week" : `Week of ${dayOf(week)}`);

const minutesText = (minutes: number) => formatDuration(Math.round(minutes * 60));

function Note({ children }: { children: string }) {
  return <Text className="font-body text-caption text-text-muted">{children}</Text>;
}

/** The week shown, between a step back and a step on. */
function WeekSwitch({ weeks, index, onChange }: { weeks: readonly TrainingWeek[]; index: number; onChange: (index: number) => void }) {
  const week = weeks[index];
  return (
    <View className="flex-row items-center justify-between">
      <RoundButton
        look="plain"
        icon="chevron-left"
        accessibilityLabel="Week before"
        disabled={index >= weeks.length - 1}
        onPress={() => onChange(index + 1)}
      />
      <Text testID="week-shown" accessibilityLiveRegion="polite" className="font-strong text-row text-text">
        {week && weekName(week, index)}
      </Text>
      <RoundButton
        look="plain"
        icon="chevron-right"
        accessibilityLabel="Week after"
        disabled={index === 0}
        onPress={() => onChange(index - 1)}
      />
    </View>
  );
}

/** What each of the last 12 weeks came to. */
interface WeekAmount {
  value: number;
  /** The amount in figures, large for the week shown. */
  text: string;
  unit?: string | undefined;
  /** The week's whole line, for a screen reader. */
  spoken: string;
  /** A short line under the number. */
  detail?: string | undefined;
}

/** The last 12 weeks as columns, oldest first, with the number of the one shown above them. */
function WeekColumns({
  weeks,
  testID,
  amountOf,
  range,
}: {
  weeks: readonly TrainingWeek[];
  testID: string;
  amountOf: (week: TrainingWeek, index: number) => WeekAmount;
  range?: { min: number; max: number } | undefined;
}) {
  const [shown, setShown] = useState(0);
  const amounts = weeks.map((week, i) => ({ week, key: String(week.weekStart), name: weekName(week, i), ...amountOf(week, i) }));
  const current = amounts[shown];
  if (!current) return null;
  const oldest = amounts.at(-1)!.week;
  return (
    <View className="gap-3">
      <WeekSwitch weeks={weeks} index={shown} onChange={setShown} />
      <View>
        <NumberDisplay testID={`${testID}-shown`} value={current.text} unit={current.unit} size="title" />
        {current.detail !== undefined && <Text className="text-center font-body text-caption text-text-muted">{current.detail}</Text>}
      </View>
      <Columns
        testID={testID}
        selected={current.key}
        range={range}
        columns={amounts.reduce<Column[]>(
          (later, { key, value, name, spoken }) => [{ key, value, accessibilityLabel: `${name}: ${spoken}` }, ...later],
          [],
        )}
      />
      <View className="flex-row justify-between">
        <Note>{dayOf(oldest)}</Note>
        <Note>This week</Note>
      </View>
    </View>
  );
}

/**
 * How the training stands against the Goal Profile, one view at a time. Overview has this week's Insights and the Trend Weight against
 * its target weekly change. The others go over the last 12 weeks: Hard Sets per muscle, progress per Exercise, volume and cardio
 * minutes. Per Exercise also lists every Exercise with Personal Records and no volume in those weeks; each opens to its Estimated 1RM
 * and Personal Records under the Load Type of its row, then its volume by week. Hard Sets and cardio stand against the Goal Profile's
 * ranges, each counted as its range counts them.
 */
export function AnalyticsScreen() {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const read = useCallback(() => {
    // Excluded Exercises too: excluding one does not undo the sets it was performed with.
    const exercises = new Map([...api.listExercises(), ...api.listExercises({ excluded: true })].map((e) => [e.id, e]));
    const exerciseOf = (id: string) => exercises.get(id) ?? null;
    const sessions = api.listSessions();
    const weighIns = api.listWeighIns();
    const targets = api.getActiveTargets();
    const now = Date.now();
    // The Sessions are read once, for the weeks below, this week's Insights and the last week's review.
    const review = targets && weeklyReview({ sessions, weighIns, exerciseOf, targets }, now);
    // Body weight is unknown until Weigh-ins exist, so bodyweight volume counts the added load only.
    const weekly = weeklyAnalytics(sessions, exerciseOf, now, null);
    return {
      review,
      exerciseById: exercises,
      muscles: api.getExerciseFilterOptions().muscles,
      targets,
      insights: targets && weekInsights({ sessions, weighIns, exerciseOf, targets }, now),
      trend: trendWeight(weighIns),
      weeks: weekly.weeks,
      rows: progressRows(
        weekly.exercises,
        recordedKinds(sessions, (id) => exercises.get(id)?.loadType ?? null),
      ),
    };
  }, [api]);
  const data = useFocusedRead(read);
  const [view, setView] = useState<AnalyticsView>("Overview");
  const [weekIndex, setWeekIndex] = useState(0);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const { weeks, rows, exerciseById, muscles, targets, trend, insights, review } = data;

  const week = weeks[weekIndex];
  if (week === undefined) return <Screen>{null}</Screen>;
  const trained = new Set(week.hardSets.map((m) => m.muscle));
  // Every muscle is listed, so one that got nothing shows as 0 rather than going unnoticed.
  const hardSets = [...week.hardSets, ...muscles.filter((m) => !trained.has(m)).map((muscle) => ({ muscle, sets: 0, primeMoverSets: 0 }))];
  const setsRange = targets && `${targets.hardSetsPerMusclePerWeek.min}–${targets.hardSetsPerMusclePerWeek.max}`;
  const cardioRange = targets && `${targets.cardioMinutesPerWeek.min}–${targets.cardioMinutesPerWeek.max} min`;
  const healthMinimum = targets?.cardioMinutesPerWeek.healthMinimum;

  const volumeOf = (volumeKg: Kg): WeekAmount => {
    const text = formatWeight(volumeKg, unit);
    return { value: volumeKg, text, unit, spoken: `${text} ${unit}` };
  };

  // With its Load Type, when the Exercise has another row to tell it from or is of another Load Type now.
  const rowName = (row: ProgressRow) => {
    const name = row.exerciseName ?? row.exerciseId;
    const apart =
      exerciseById.get(row.exerciseId)?.loadType !== row.loadType || rows.some((r) => r !== row && r.exerciseId === row.exerciseId);
    return apart ? `${name} · ${LOAD_TYPE_LABELS[row.loadType]}` : name;
  };

  return (
    <Screen>
      <ChipRow label="View">
        {VIEWS.map((v) => (
          <Chip key={v} label={v} selected={v === view} onPress={() => setView(v)} />
        ))}
      </ChipRow>
      {view === "Overview" && (
        <>
          <DeloadSuggestion suggestion={review?.deload ?? null} />
          <Insights title="Insights this week" insights={insights} empty="No Insights this week." />
          {targets && (
            <Card>
              <IconHeader icon="scale-bathroom" title="Trend Weight" />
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
          <ListRow icon="calendar-check-outline" title="Weekly Review" onPress={() => router.push("/weekly-review")} />
        </>
      )}
      {view === "Hard Sets" && (
        <>
          <WeekSwitch weeks={weeks} index={weekIndex} onChange={setWeekIndex} />
          <Card>
            <ExplainedHeader title={targets ? `Hard Sets, target ${setsRange}` : "Hard Sets"} about="Hard Sets">
              <Note>
                {`Working, drop and failure sets, Monday to Sunday. A primary muscle counts ${MUSCLE_WEIGHTS.primary}, a secondary muscle ${MUSCLE_WEIGHTS.secondary}; one side of a unilateral set counts half.`}
              </Note>
              {targets && (
                <Note>
                  {`${targets.goalProfile} target: ${setsRange} prime-mover sets per muscle per week. A prime-mover set counts only for the muscles it trains as primary ones. Sets where a muscle only helps are shown under its name, half each.`}
                </Note>
              )}
            </ExplainedHeader>
            {hardSets.map(({ muscle, sets, primeMoverSets }) => {
              const helping = sets - primeMoverSets;
              return (
                <BarRow
                  key={muscle}
                  testID="muscle-hard-sets"
                  label={sentence(muscle)}
                  detail={targets && helping > 0 ? `+${helping} helping` : undefined}
                  text={String(targets ? primeMoverSets : sets)}
                  value={targets ? primeMoverSets : sets}
                  range={targets?.hardSetsPerMusclePerWeek}
                  most={Math.max(...hardSets.map((m) => m.sets))}
                  accessibilityLabel={`${muscle}: ${sets}${targets ? `. Prime-mover sets: ${primeMoverSets} · target ${setsRange}` : ""}`}
                />
              );
            })}
          </Card>
        </>
      )}
      {view === "Volume" && (
        <Card>
          <ExplainedHeader title="Total volume per week" about="volume">
            <Note>Load × reps of Hard Sets. Bodyweight Exercises count their added load only, assisted ones nothing.</Note>
          </ExplainedHeader>
          <WeekColumns weeks={weeks} testID="week-volume" amountOf={(w) => volumeOf(w.volumeKg)} />
        </Card>
      )}
      {view === "Per Exercise" && (
        // Not in a Card: an opened Exercise's progress has Cards of its own.
        <View className="gap-2">
          <View>
            <SectionHeader title="Progress per Exercise" />
            {rows.some((row) => row.volume) && <Note>Volume over 12 weeks</Note>}
          </View>
          {rows.length === 0 && (
            <EmptyState
              icon="chart-bar"
              title="Nothing to show yet"
              message="Progress comes from the Hard Sets and Cardio Log distances of finished Sessions."
            />
          )}
          {rows.map((row) => {
            const key = `${row.exerciseId}:${row.loadType}`;
            const { volume } = row;
            const total = volume && formatWeight(volume.totalKg, unit);
            return (
              <View key={key}>
                <ListRow
                  leading={<ExerciseThumb exerciseId={row.exerciseId} size="small" />}
                  title={rowName(row)}
                  subtitle={volume ? undefined : "No volume in the last 12 weeks"}
                  // The row's own name hides what is inside it from a screen reader, so the total is part of the name.
                  {...(total !== null && { name: `${total} ${unit} over 12 weeks` })}
                  trailing={
                    total !== null && (
                      <View testID="exercise-total">
                        <NumberDisplay value={total} unit={unit} size="heading" />
                      </View>
                    )
                  }
                  onPress={() => setOpenRow(openRow === key ? null : key)}
                />
                {openRow === key && (
                  <>
                    <ExerciseProgress exerciseId={row.exerciseId} loadType={row.loadType} />
                    {volume && (
                      <Card>
                        <SectionHeader title="Volume per week" />
                        <WeekColumns
                          weeks={weeks}
                          testID="exercise-week-volume"
                          amountOf={(_, i) => volumeOf(volume.weeklyKg[i] ?? kg(0))}
                        />
                      </Card>
                    )}
                  </>
                )}
              </View>
            );
          })}
        </View>
      )}
      {view === "Cardio" && (
        <Card>
          <ExplainedHeader title={cardioRange ? `Cardio, target ${cardioRange}` : "Cardio"} about="cardio minutes">
            {targets ? (
              <Note>
                {`${targets.goalProfile} target: ${cardioRange} of moderate cardio per week. A moderate minute counts once, a vigorous one twice, an easy one not at all.`}
              </Note>
            ) : (
              <Note>Minutes of every Cardio Log, Monday to Sunday.</Note>
            )}
            {healthMinimum && <Note>{`Health guideline: at least ${healthMinimum.minutes} min a week.`}</Note>}
          </ExplainedHeader>
          <WeekColumns
            weeks={weeks}
            testID="week-cardio"
            range={targets?.cardioMinutesPerWeek}
            amountOf={(w) => {
              const value = targets ? w.moderateCardioMinutes : w.cardioMinutes;
              const figure = cardioFigure(value);
              const total = cardioFigure(w.cardioMinutes);
              const totalText = [total.value, total.unit].filter(Boolean).join(" ");
              return {
                value,
                text: figure.value,
                unit: figure.unit,
                detail: targets && w.cardioMinutes !== w.moderateCardioMinutes ? `${totalText} done` : undefined,
                spoken: `${totalText}${targets ? `. Moderate-equivalent: ${minutesText(w.moderateCardioMinutes)} · target ${cardioRange}` : ""}`,
              };
            }}
          />
        </Card>
      )}
    </Screen>
  );
}
