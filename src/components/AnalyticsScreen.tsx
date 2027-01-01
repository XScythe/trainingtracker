import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Text, View, type ScrollView } from "react-native";
import { weekInsights } from "../domain/best-practice-checks";
import { formatDuration } from "../domain/cardio-log";
import { recordedKinds, type RecordedKind } from "../domain/personal-records";
import { bodyWeightByDay, trendWeight } from "../domain/trend-weight";
import { kg, type Kg, formatVolume } from "../domain/units";
import { MUSCLE_WEIGHTS, weeklyAnalytics, type ExerciseVolume, type TrainingWeek } from "../domain/weekly-analytics";
import { weekText } from "../domain/training-days";
import { exerciseRecords } from "../domain/exercise-records";
import { reviewWeekStart, weeklyReview } from "../domain/weekly-review";
import { cardioFigure, sentence } from "./sessionFormat";
import { useAppData } from "./AppDataProvider";
import { DeloadSuggestion } from "./DeloadSuggestion";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { ExplainedHeader } from "./ExplainedHeader";
import { ExerciseProgress } from "./ExerciseProgress";
import { ExerciseThumb } from "./ExercisePhoto";
import { InsightAction, Insights } from "./Insights";
import { BarRow } from "./ui/BarRow";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Columns, type Column } from "./ui/Columns";
import { Records } from "./Records";
import { EmptyState } from "./ui/EmptyState";
import { IconHeader } from "./ui/IconHeader";
import { ListRow } from "./ui/ListRow";
import { NumberDisplay } from "./ui/NumberDisplay";
import { RoundButton } from "./ui/RoundButton";
import { Scale } from "./ui/Scale";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { WeeklyChange } from "./WeeklyChange";
import { lastWeekText } from "./week-range";
import { useFocusedRead } from "./useFocusedRead";

const VIEWS = ["Overview", "Weeks", "Exercises", "Records"] as const;
/** What the last weeks are counted in. */
const WEEKLY = ["Hard Sets", "Volume", "Cardio"] as const;

const stagesOf = <Name extends string>(names: readonly Name[]) =>
  names.map((name) => ({ value: name, text: name, accessibilityLabel: name }));

/** An Exercise under one Load Type, as Exercises lists it; `volume` is null without volume in the weeks shown. */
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
 * its target weekly change. Weeks goes over the last 12 of them, in Hard Sets per muscle, volume or cardio minutes, and Exercises over the
 * progress of each. Exercises also lists every Exercise with Personal Records and no volume in those weeks; each opens to its Estimated 1RM
 * and Personal Records under the Load Type of its row, then its volume by week. Hard Sets and cardio stand against the Goal Profile's
 * ranges, each counted as its range counts them.
 */
export function AnalyticsScreen() {
  const api = useAppData();
  const router = useRouter();
  const navigation = useNavigation<{ setParams: (params: { view: undefined }) => void }>();
  const unit = api.getWeightUnit() ?? "kg";
  const read = useCallback(() => {
    const now = Date.now();
    // Read once, for the weeks below, this week's Insights and the last week's review.
    const training = api.getTrainingRecord();
    const { sessions, weighIns, exerciseOf, targets, firstWeekday } = training;
    const judged = targets && { ...training, targets };
    const loadTypeOf = (id: string) => exerciseOf(id)?.loadType ?? null;
    // Before the first Weigh-in the body weighed about what it did then: counted as nothing, the first would look like a leap in volume.
    const bodyWeightOn = bodyWeightByDay(weighIns);
    const counted = weeklyAnalytics(sessions, exerciseOf, now, firstWeekday, (time) => bodyWeightOn(time) ?? weighIns[0]?.weightKg ?? null);
    return {
      now,
      firstWeekday,
      review: judged && weeklyReview(judged, now),
      loadTypeOf,
      muscles: api.getExerciseFilterOptions().muscles,
      targets,
      insights: judged && weekInsights(judged, now),
      records: exerciseRecords(sessions, loadTypeOf),
      trend: trendWeight(weighIns),
      weeks: counted.weeks,
      rows: progressRows(counted.exercises, recordedKinds(sessions, loadTypeOf)),
    };
  }, [api]);
  const data = useFocusedRead(read);
  const [view, setView] = useState<(typeof VIEWS)[number]>("Overview");
  // The Weekly Review leads to this week, which is the top of the Overview, whatever view and scroll offset the tab was left on. Taken once:
  // asked again, it works again.
  const body = useRef<ComponentRef<typeof ScrollView>>(null);
  const { view: asked } = useLocalSearchParams<{ view?: "Overview" }>();
  if (asked !== undefined && asked !== view) setView(asked);
  useEffect(() => {
    // This screen's own, not the router's: the screen that asked may still be the one in focus.
    if (asked === undefined) return;
    body.current?.scrollTo({ y: 0, animated: false });
    navigation.setParams({ view: undefined });
  }, [asked, navigation]);
  const [weekly, setWeekly] = useState<(typeof WEEKLY)[number]>("Hard Sets");
  const [weekIndex, setWeekIndex] = useState(0);
  // Any number of them: one that closed another above it would leave from under the thumb.
  const [openRows, setOpenRows] = useState<ReadonlySet<string>>(new Set());
  const { weeks, rows, loadTypeOf, muscles, targets, trend, insights, review, now, firstWeekday, records } = data;
  // What the body weight does is said once, in its own card.
  const weightInsight = insights?.find(({ check }) => check === "trend-weight");
  const otherInsights = insights && insights.filter((insight) => insight !== weightInsight);

  const week = weeks[weekIndex];
  if (week === undefined) return <Screen>{null}</Screen>;
  const trained = new Set(week.hardSets.map((m) => m.muscle));
  // Every muscle is listed, so one that got nothing shows as 0 rather than going unnoticed.
  const hardSets = [...week.hardSets, ...muscles.filter((m) => !trained.has(m)).map((muscle) => ({ muscle, sets: 0, primeMoverSets: 0 }))];
  const setsRange = targets && `${targets.hardSetsPerMusclePerWeek.min}–${targets.hardSetsPerMusclePerWeek.max}`;
  const cardioRange = targets && `${targets.cardioMinutesPerWeek.min}–${targets.cardioMinutesPerWeek.max} min`;
  const healthMinimum = targets?.cardioMinutesPerWeek.healthMinimum;

  const volumeOf = (volumeKg: Kg): WeekAmount => {
    const text = formatVolume(volumeKg, unit);
    return { value: volumeKg, text, unit, spoken: `${text} ${unit}` };
  };

  // With its Load Type, when the Exercise has another row to tell it from or is of another Load Type now.
  const rowName = (row: RecordedKind) => {
    const name = row.exerciseName ?? row.exerciseId;
    const apart =
      loadTypeOf(row.exerciseId) !== row.loadType || rows.some((r) => r.loadType !== row.loadType && r.exerciseId === row.exerciseId);
    return apart ? `${name} · ${LOAD_TYPE_LABELS[row.loadType]}` : name;
  };

  return (
    <Screen scrollRef={body}>
      <Scale small tone="chosen" label="View" stages={stagesOf(VIEWS)} selected={view} onChoose={setView} />
      {view === "Weeks" && <Scale small label="Counted in" stages={stagesOf(WEEKLY)} selected={weekly} onChoose={setWeekly} />}
      {view === "Overview" && (
        <>
          <DeloadSuggestion suggestion={review?.deload ?? null} />
          {!(weightInsight && otherInsights?.length === 0) && (
            <Insights title="Insights this week" insights={otherInsights} empty="No Insights this week." />
          )}
          {targets && (
            <Card>
              <IconHeader icon="scale-bathroom" title="Trend Weight" />
              {trend.length > 0 ? (
                <>
                  <WeeklyChange trend={trend} targets={targets} unit={unit} now={now} />
                  {weightInsight && <InsightAction insight={weightInsight} />}
                </>
              ) : (
                <>
                  <EmptyState quiet title="No Weigh-ins yet" />
                  <Button icon="plus" label="Record Weigh-in" onPress={() => router.push("/weigh-ins/new", { withAnchor: true })} />
                </>
              )}
            </Card>
          )}
          <ListRow
            icon="calendar-check-outline"
            title="Weekly Review"
            subtitle={lastWeekText(reviewWeekStart(now, firstWeekday))}
            onPress={() => router.push("/weekly-review")}
          />
          {records[0] && (
            <ListRow
              icon="trophy-outline"
              title="Records"
              subtitle={`Newest: ${rowName(records[0])}`}
              oneLineSubtitle
              onPress={() => setView("Records")}
            />
          )}
        </>
      )}
      {view === "Weeks" && weekly === "Hard Sets" && (
        <>
          <WeekSwitch weeks={weeks} index={weekIndex} onChange={setWeekIndex} />
          <Card>
            <ExplainedHeader title={targets ? `Hard Sets, target ${setsRange}` : "Hard Sets"} about="Hard Sets">
              <Note>
                {`Working, drop and failure sets, ${weekText(firstWeekday)}. A primary muscle counts ${MUSCLE_WEIGHTS.primary}, a secondary muscle ${MUSCLE_WEIGHTS.secondary}; one side of a unilateral set counts half.`}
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
      {view === "Weeks" && weekly === "Volume" && (
        <Card>
          <ExplainedHeader title="Total volume per week" about="volume">
            <Note>
              Load × reps of Hard Sets. Once there is a Weigh-in, a bodyweight Exercise adds the part of you it moves: all in a pull-up, two
              thirds in a push-up, none in a crunch.
            </Note>
          </ExplainedHeader>
          <WeekColumns weeks={weeks} testID="week-volume" amountOf={(w) => volumeOf(w.volumeKg)} />
        </Card>
      )}
      {view === "Exercises" && (
        // Not in a Card: an opened Exercise's progress has Cards of its own.
        <View className="gap-2">
          {rows.some((row) => row.volume) && <SectionHeader title={`Volume in 12 weeks, ${unit}`} />}
          {rows.length === 0 && <EmptyState icon="chart-bar" title="Nothing to show yet" />}
          {rows.map((row) => {
            const key = `${row.exerciseId}:${row.loadType}`;
            const { volume } = row;
            const total = volume && formatVolume(volume.totalKg, unit);
            return (
              <View key={key}>
                <ListRow
                  leading={<ExerciseThumb exerciseId={row.exerciseId} size="small" />}
                  title={rowName(row)}
                  // The row's own name hides what is inside it from a screen reader, so the total is part of the name.
                  name={total === null ? "no volume in the last 12 weeks" : `${total} ${unit} over 12 weeks`}
                  trailing={
                    total !== null && (
                      <View testID="exercise-total">
                        <NumberDisplay value={total} size="heading" />
                      </View>
                    )
                  }
                  expanded={openRows.has(key)}
                  onPress={() => setOpenRows((open) => new Set(open.has(key) ? [...open].filter((k) => k !== key) : [...open, key]))}
                />
                {openRows.has(key) && (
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
      {view === "Records" && <Records records={records} nameOf={rowName} unit={unit} />}
      {view === "Weeks" && weekly === "Cardio" && (
        <Card>
          <ExplainedHeader title={cardioRange ? `Cardio, target ${cardioRange}` : "Cardio"} about="cardio minutes">
            {targets ? (
              <Note>
                {`${targets.goalProfile} target: ${cardioRange} of moderate cardio per week. A moderate minute counts once, a vigorous one twice, an easy one not at all.`}
              </Note>
            ) : (
              <Note>{`Minutes of every Cardio Log, ${weekText(firstWeekday)}.`}</Note>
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
                // Its line stays in a week with nothing to say, so that the columns keep their place.
                detail: targets ? (w.cardioMinutes !== w.moderateCardioMinutes ? `${totalText} done` : " ") : undefined,
                spoken: `${totalText}${targets ? `. Moderate-equivalent: ${minutesText(w.moderateCardioMinutes)} · target ${cardioRange}` : ""}`,
              };
            }}
          />
        </Card>
      )}
    </Screen>
  );
}
