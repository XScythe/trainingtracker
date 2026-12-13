import { useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import type { LoadType } from "../domain/exercise-enrichment";
import { sessionReport, type ExerciseComparison, type ExerciseReport, type Verdict } from "../domain/session-report";
import { measureFor } from "../domain/set-prescription";
import { formatWeight, type WeightUnit } from "../domain/units";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { SessionPersonalRecords } from "./SessionPersonalRecords";
import { formatDuration, formatDate } from "./sessionFormat";

const kg = (value: number, unit: WeightUnit) => `${formatWeight(value, unit)} ${unit}`;

const AMOUNT_NAME = { reps: "Reps", seconds: "Seconds", km: "km" } as const;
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

const against = (verdict: Verdict) => (verdict === "same" ? "same as" : `${verdict} than`);

/** The comparison lines, e.g. "Load 62.5 kg, better than 60 kg" and "Reps 12, worse than 16"; each only where the Sessions measured the same thing. */
function comparisonLines(exercise: ExerciseReport, c: ExerciseComparison, unit: WeightUnit): string[] {
  const lines: string[] = [];
  const loadName = LOAD_NAME[exercise.loadType];
  if (c.load && loadName) lines.push(`${loadName} ${kg(c.load.kg, unit)}, ${against(c.load.verdict)} ${kg(c.load.previousKg, unit)}`);
  if (c.amount)
    lines.push(`${AMOUNT_NAME[measureFor(exercise.loadType)]} ${c.amount.total}, ${against(c.amount.verdict)} ${c.amount.previous}`);
  return lines;
}

/** The Session Report of a finished Session: what it totalled and how each Exercise did against the last time. */
export function SessionReportScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const session = api.getSession(sessionId)!;
  // Bodyweight and assisted volume use the body weight of the Session's day; before the first Weigh-in it is unknown.
  const report = sessionReport(session, api.getPreviousSession(sessionId), api.getBodyWeightKg(session.startedAt));

  return (
    <ScrollView className="flex-1 bg-bg px-4 pt-2">
      <Text className="text-xl font-bold text-text">{session.title}</Text>
      <Text className="text-text-muted">{formatDate(session.startedAt)}</Text>
      <View className="mt-3">
        {report.durationMs !== null && (
          <Text testID="report-duration" className="text-text">{`Duration: ${formatDuration(report.durationMs)}`}</Text>
        )}
        <Text testID="report-hard-sets" className="text-text">{`Hard Sets: ${report.hardSets}`}</Text>
        <Text testID="report-volume" className="text-text">{`Total volume: ${kg(report.volumeKg, unit)}`}</Text>
      </View>
      {!report.comparesWithPrevious && (
        <Text className="mt-3 text-text-muted">First {session.title} Session: nothing to compare with yet.</Text>
      )}
      {report.exercises.map((exercise) => (
        <View key={`${exercise.exerciseId}:${exercise.loadType}`} testID="report-exercise" className="border-b border-border py-3">
          <Text className="text-base font-bold text-text">{rowTitle(exercise, report.exercises)}</Text>
          <Text className="text-text">{`${exercise.hardSets} Hard ${exercise.hardSets === 1 ? "Set" : "Sets"} · ${kg(exercise.volumeKg, unit)}`}</Text>
          {exercise.comparison &&
            comparisonLines(exercise, exercise.comparison, unit).map((line) => (
              <Text key={line} testID="report-comparison" className="text-text-muted">
                {line}
              </Text>
            ))}
        </View>
      ))}
      <SessionPersonalRecords sessionId={sessionId} exercises={session.exercises} cardioLogs={session.cardioLogs} />
      {/* Insights get their own section here, below the totals, comparison and Personal Records. */}
      <View className="flex-row py-4">
        <Action label="Done" onPress={() => (router.canGoBack() ? router.back() : router.dismissTo("/"))} />
      </View>
    </ScrollView>
  );
}
