import { Text, View } from "react-native";
import type { CardioLog, SessionExercise } from "../data/sessions";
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
export function SessionPersonalRecords({
  sessionId,
  exercises,
  cardioLogs,
}: {
  sessionId: string;
  exercises: readonly SessionExercise[];
  cardioLogs: readonly CardioLog[];
}) {
  const api = useAppData();
  const unit = api.getWeightUnit() ?? "kg";
  // An Exercise performed twice, or also in a Cardio Log, is one entry; under two Load Types, one for each. Which Load Types the
  // Session performed it under is what its history says.
  const performed = [...new Map([...exercises, ...cardioLogs].map((e) => [e.exerciseId, e.exerciseName])).entries()].flatMap(
    ([exerciseId, exerciseName]) => {
      const history = api.getExerciseHistory(exerciseId);
      const loadTypes = [...new Set(history.filter((p) => p.sessionId === sessionId).map((p) => p.loadType))];
      return loadTypes.map((loadType) => ({
        exerciseId,
        name: exerciseName ?? exerciseId,
        loadType,
        underTwo: loadTypes.length > 1,
        records: personalRecordsSet(history, sessionId, loadType),
      }));
    },
  );
  const set = performed.filter(({ records }) => records.length > 0);
  if (set.length === 0) return null;

  return (
    <View className="mt-4">
      <Card testID="report-personal-records">
        <SectionHeader title="Personal Records" />
        {set.map(({ exerciseId, name, loadType, underTwo, records }) => (
          <View key={`${exerciseId}:${loadType}`}>
            <Text className="font-strong text-body text-text">{underTwo ? `${name} · ${LOAD_TYPE_LABELS[loadType]}` : name}</Text>
            {records.map((record) => (
              <Text
                key={`${record.kind}:${"loadKg" in record ? record.loadKg : ""}`}
                testID="personal-record"
                className="font-body text-body text-accent"
              >
                {recordText(record, loadType, unit)}
              </Text>
            ))}
          </View>
        ))}
      </Card>
    </View>
  );
}
