import { useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import type { LoadType } from "../domain/exercise-enrichment";
import { sessionReport, type ExerciseComparison, type ExerciseReport, type Verdict } from "../domain/session-report";
import { measureFor } from "../domain/set-prescription";
import { formatWeight, type WeightUnit } from "../domain/units";
import { Action } from "./Action";
import { useAppData } from "./AppDataProvider";
import { formatDuration, formatSessionDate } from "./sessionFormat";

const kg = (value: number, unit: WeightUnit) => `${formatWeight(value, unit)} ${unit}`;

const AMOUNT_NAME = { reps: "Reps", seconds: "Seconds", km: "km" } as const;
const LOAD_NAME: Partial<Record<LoadType, string>> = { external: "Load", bodyweight: "Added load", assisted: "Assistance" };
const against = (verdict: Verdict) => (verdict === "same" ? "same as" : `${verdict} than`);

/** The comparison lines, e.g. "Load 62.5 kg, better than 60 kg" and "Reps 12, worse than 16"; holds and distances have no load line. */
function comparisonLines(exercise: ExerciseReport, c: ExerciseComparison, unit: WeightUnit): string[] {
  const lines = [`${AMOUNT_NAME[measureFor(exercise.loadType)]} ${c.amount}, ${against(c.reps)} ${c.previousAmount}`];
  const loadName = LOAD_NAME[exercise.loadType];
  if (loadName) lines.unshift(`${loadName} ${kg(c.loadKg, unit)}, ${against(c.load)} ${kg(c.previousLoadKg, unit)}`);
  return lines;
}

/** The Session Report of a finished Session: what it totalled and how each Exercise did against the last time. */
export function SessionReportScreen({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const unit = api.getWeightUnit() ?? "kg";
  const session = api.getSession(sessionId)!;
  // Body weight is unknown until Weigh-ins exist, so bodyweight volume counts the added load only.
  const report = sessionReport(session, api.getPreviousSession(sessionId), null);

  return (
    <ScrollView className="flex-1 bg-white px-4 pt-2">
      <Text className="text-xl font-bold">{session.title}</Text>
      <Text className="text-gray-600">{formatSessionDate(session.startedAt)}</Text>
      <View className="mt-3">
        {report.durationMs !== null && <Text testID="report-duration">{`Duration: ${formatDuration(report.durationMs)}`}</Text>}
        <Text testID="report-hard-sets">{`Hard Sets: ${report.hardSets}`}</Text>
        <Text testID="report-volume">{`Total volume: ${kg(report.volumeKg, unit)}`}</Text>
      </View>
      {!report.comparesWithPrevious && (
        <Text className="mt-3 text-gray-600">First {session.title} Session: nothing to compare with yet.</Text>
      )}
      {report.exercises.map((exercise) => (
        <View key={exercise.exerciseId} testID="report-exercise" className="border-b border-gray-200 py-3">
          <Text className="text-base font-bold">{exercise.exerciseName ?? exercise.exerciseId}</Text>
          <Text>{`${exercise.hardSets} Hard ${exercise.hardSets === 1 ? "Set" : "Sets"} · ${kg(exercise.volumeKg, unit)}`}</Text>
          {exercise.comparison &&
            comparisonLines(exercise, exercise.comparison, unit).map((line) => (
              <Text key={line} testID="report-comparison" className="text-gray-700">
                {line}
              </Text>
            ))}
        </View>
      ))}
      {/* Personal Records and Insights get their own sections here, below the totals and comparison. */}
      <View className="flex-row py-4">
        <Action label="Done" onPress={() => (router.canGoBack() ? router.back() : router.dismissTo("/"))} />
      </View>
    </ScrollView>
  );
}
