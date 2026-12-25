import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import type { LoadType } from "../domain/exercise-enrichment";
import { sessionInsights } from "../domain/best-practice-checks";
import { comparableSessions, sessionReport, type ExerciseComparison, type ExerciseReport, type Verdict } from "../domain/session-report";
import { distanceUnitFor, formatDistanceAmount, formatWeight, type Kg, type WeightUnit } from "../domain/units";
import { weekStart } from "../domain/weekly-analytics";
import { useAppData } from "./AppDataProvider";
import { ExerciseThumb } from "./ExercisePhoto";
import { checkedExercises, Insights } from "./Insights";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { SessionEffort } from "./SessionEffort";
import { SessionPersonalRecords } from "./SessionPersonalRecords";
import { formatDuration, formatDate } from "./sessionFormat";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { NumberDisplay } from "./ui/NumberDisplay";
import { RoundButton } from "./ui/RoundButton";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

const kg = (value: Kg, unit: WeightUnit) => `${formatWeight(value, unit)} ${unit}`;

const AMOUNT_NAME = { reps: "Reps", seconds: "Seconds" } as const;
export const LOAD_NAME: Partial<Record<LoadType, string>> = {
  external: "Load",
  bodyweight: "Added load",
  assisted: "Assistance",
  time: "Load",
};
/** The row's Exercise, with its Load Type when the same Exercise has another row to tell it from. */
function rowTitle(row: ExerciseReport, rows: readonly ExerciseReport[]): string {
  const name = row.exerciseName ?? row.exerciseId;
  return rows.some((r) => r !== row && r.exerciseId === row.exerciseId) ? `${name} · ${LOAD_TYPE_LABELS[row.loadType]}` : name;
}

/** Two figures that read the same are called the same, however little they differ beyond the places shown. */
const against = (now: string, previous: string, verdict: Verdict) =>
  `${now}, ${verdict === "same" || now === previous ? "same as" : `${verdict} than`} ${previous}`;

/** One line, and whether it is progress: read from its words, so that two figures that read the same never are. */
interface ComparisonLine {
  text: string;
  verdict: Verdict;
}

/** The comparison lines, e.g. "Load 62.5 kg, better than 60 kg" and "Reps 12, worse than 16"; each only where the Sessions measured the same thing. */
function comparisonLines(exercise: ExerciseReport, c: ExerciseComparison, unit: WeightUnit): ComparisonLine[] {
  const lines: ComparisonLine[] = [];
  const loadName = LOAD_NAME[exercise.loadType];
  if (c.load && loadName) {
    const { verdict } = c.load;
    lines.push({ text: `${loadName} ${against(kg(c.load.kg, unit), kg(c.load.previousKg, unit), verdict)}`, verdict });
  }
  if (c.amount?.measure === "km") {
    const [total, previous] = [formatDistanceAmount(c.amount.total, unit), formatDistanceAmount(c.amount.previous, unit)];
    lines.push({ text: `${distanceUnitFor(unit)} ${against(total, previous, c.amount.verdict)}`, verdict: c.amount.verdict });
  } else if (c.amount) {
    const { measure, total, previous, verdict } = c.amount;
    lines.push({ text: `${AMOUNT_NAME[measure]} ${against(String(total), String(previous), verdict)}`, verdict });
  }
  return lines;
}

/**
 * The Session Report of a finished Session: what it totalled and how each Exercise did against the last time, with the way
 * to comparing it and to editing it.
 */
export function SessionReportScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const [session, setSession] = useState(() => api.getSession(sessionId)!);
  // Its Set Logs can be edited from here, so it is read again on return.
  useFocusEffect(useCallback(() => setSession((shown) => api.getSession(sessionId) ?? shown), [api, sessionId]));
  // Bodyweight and assisted volume use the body weight of the Session's day; before the first Weigh-in it is unknown.
  const previous = api.getPreviousSession(sessionId);
  const report = sessionReport(session, previous, api.getBodyWeightKg(session.startedAt));
  // Without a Session before it, only a later one is left to compare with, so the years before are never read.
  const comparable = previous !== null || comparableSessions(session, api.listSessions({ from: session.startedAt })).length > 0;
  const readInsights = useCallback(() => {
    const targets = api.getActiveTargets();
    if (!targets) return null;
    const read = api.getSession(sessionId)!;
    // The Insights on a Session are about it and the totals of its week.
    const week = { from: weekStart(read.startedAt), before: weekStart(read.startedAt, -1) };
    const record = { sessions: api.listSessions(week), weighIns: api.listWeighIns(), exerciseOf: checkedExercises(api), targets };
    return sessionInsights(record, read, Date.now());
  }, [api, sessionId]);
  const [insights, setInsights] = useState(readInsights);
  // Coming back from Settings shows what the settings chosen there make of the Session.
  useFocusEffect(useCallback(() => setInsights(readInsights()), [readInsights]));

  return (
    <Screen
      footer={
        <Button variant="primary" size="large" label="Done" onPress={() => (router.canGoBack() ? router.back() : router.dismissTo("/"))} />
      }
    >
      <View>
        <SectionHeader
          variant="title"
          title={session.title}
          action={
            session.endedAt !== null && (
              <RoundButton
                look="plain"
                icon="pencil-outline"
                accessibilityLabel="Edit Session"
                onPress={() => router.push({ pathname: "/history/[id]", params: { id: sessionId } })}
              />
            )
          }
        />
        <Text className="font-body text-caption text-text-muted">{formatDate(session.startedAt)}</Text>
      </View>
      <Card>
        <View className="flex-row flex-wrap justify-around gap-4">
          {report.durationMs !== null && (
            <NumberDisplay testID="report-duration" size="title" label="Duration" value={formatDuration(report.durationMs)} />
          )}
          <NumberDisplay testID="report-hard-sets" size="title" label="Hard Sets" value={String(report.hardSets)} />
          <NumberDisplay testID="report-volume" size="title" label="Total volume" value={formatWeight(report.volumeKg, unit)} unit={unit} />
        </View>
      </Card>
      {session.endedAt !== null && <SessionEffort session={session} onAnswer={() => setSession(api.getSession(sessionId)!)} />}
      {!report.comparesWithPrevious && (
        <Text className="font-body text-body text-text-muted">First {session.title} Session: nothing to compare with yet.</Text>
      )}
      {report.exercises.map((exercise) => (
        <Card key={`${exercise.exerciseId}:${exercise.loadType}`} testID="report-exercise">
          <View className="flex-row items-center gap-3">
            <ExerciseThumb exerciseId={exercise.exerciseId} />
            <View className="flex-1 gap-0.5">
              <SectionHeader title={rowTitle(exercise, report.exercises)} />
              <Text className="font-body text-body text-text-muted">{`${exercise.hardSets} Hard ${exercise.hardSets === 1 ? "Set" : "Sets"} · ${kg(exercise.volumeKg, unit)}`}</Text>
            </View>
          </View>
          {exercise.comparison &&
            comparisonLines(exercise, exercise.comparison, unit).map(({ text, verdict }) => (
              <Text
                key={text}
                testID="report-comparison"
                className={`font-strong text-body ${verdict === "better" && text.includes("better than") ? "text-accent" : "text-text-muted"}`}
              >
                {text}
              </Text>
            ))}
        </Card>
      ))}
      <SessionPersonalRecords sessionId={sessionId} exercises={session.exercises} cardioLogs={session.cardioLogs} />
      {/* Insights get their own section here, below the totals, comparison and Personal Records. */}
      <Insights title="Insights" insights={insights} empty="No Insights for this Session." />
      {session.endedAt !== null && comparable && (
        <Button
          label="Compare"
          name={session.title}
          icon="compare-horizontal"
          onPress={() => router.push({ pathname: "/history/compare/[id]", params: { id: sessionId } })}
        />
      )}
    </Screen>
  );
}
