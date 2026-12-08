import { Text, View } from "react-native";
import type { SessionExercise } from "../data/sessions";
import type { LoadType } from "../domain/exercise-enrichment";
import { personalRecordsSet, type NewPersonalRecord } from "../domain/personal-records";
import { formatDistance, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { kgText, LOAD_RECORD_LABEL, loadText, repsText } from "./recordFormat";
import { Card } from "./ui/Card";
import { SectionHeader } from "./ui/SectionHeader";

/** One new Personal Record as the user reads it, e.g. "Heaviest load: 62.5 kg, was 60 kg". */
function recordText(record: NewPersonalRecord, loadType: LoadType, unit: WeightUnit): string {
  switch (record.kind) {
    case "load":
      return `${LOAD_RECORD_LABEL[loadType]}: ${kgText(record.loadKg, unit)}, was ${kgText(record.previousKg, unit)}`;
    case "reps":
      return `Most reps at ${loadText(record.loadKg, loadType, unit)}: ${repsText(record.reps)}, was ${record.previousReps}`;
    case "estimated-1rm":
      return `Estimated 1RM: ${kgText(record.kg, unit)}, was ${kgText(record.previousKg, unit)}`;
    case "volume":
      return `Session volume: ${kgText(record.kg, unit)}, was ${kgText(record.previousKg, unit)}`;
    case "hold":
      return `Longest hold: ${record.seconds} s, was ${record.previousSeconds} s`;
    case "distance":
      return `Longest distance: ${formatDistance(record.km, unit)}, was ${formatDistance(record.previousKm, unit)}`;
  }
}

/** The Session Report's new Personal Records, Exercise by Exercise; nothing when the Session set none. */
export function SessionPersonalRecords({ sessionId, exercises }: { sessionId: string; exercises: readonly SessionExercise[] }) {
  const api = useAppData();
  const unit = api.getWeightUnit() ?? "kg";
  // An Exercise performed twice is one entry; performed under two Load Types, one for each.
  const performed = [...new Map(exercises.map((e) => [JSON.stringify([e.exerciseId, e.loadType]), e])).values()];
  const set = performed
    .map((exercise) => ({
      exercise,
      records: personalRecordsSet(api.getExerciseHistory(exercise.exerciseId), sessionId, exercise.loadType),
    }))
    .filter(({ records }) => records.length > 0);
  if (set.length === 0) return null;
  const underTwo = (id: string) => performed.filter((e) => e.exerciseId === id).length > 1;

  return (
    <View className="mt-4">
      <Card testID="report-personal-records">
        <SectionHeader title="Personal Records" />
        {set.map(({ exercise, records }) => {
          const name = exercise.exerciseName ?? exercise.exerciseId;
          return (
            <View key={`${exercise.exerciseId}:${exercise.loadType}`}>
              <Text className="font-strong text-body text-text">
                {underTwo(exercise.exerciseId) ? `${name} · ${LOAD_TYPE_LABELS[exercise.loadType]}` : name}
              </Text>
              {records.map((record) => {
                const text = recordText(record, exercise.loadType, unit);
                return (
                  <Text
                    key={`${record.kind}:${"loadKg" in record ? record.loadKg : ""}`}
                    testID="personal-record"
                    className="font-body text-body text-accent"
                  >
                    {text}
                  </Text>
                );
              })}
            </View>
          );
        })}
      </Card>
    </View>
  );
}
