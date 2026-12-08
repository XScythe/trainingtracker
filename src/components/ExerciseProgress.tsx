import { Text, View } from "react-native";
import type { Exercise } from "../data/api";
import { estimatedOneRepMaxSeries, personalRecords, type PersonalRecords } from "../domain/personal-records";
import { isHardSet } from "../domain/progression";
import { measureFor } from "../domain/set-prescription";
import { formatDistanceAmount, distanceUnitFor, formatWeight, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { OneRepMaxChart } from "./OneRepMaxChart";
import { LOAD_RECORD_LABEL, loadText, repsText } from "./recordFormat";
import { Card } from "./ui/Card";
import { ListRow } from "./ui/ListRow";
import { NumberDisplay } from "./ui/NumberDisplay";
import { SectionHeader } from "./ui/SectionHeader";

const Note = ({ children }: { children: string }) => <Text className="font-body text-body text-text-muted">{children}</Text>;

/** The records that are one number, each with its label and unit. */
function numbersOf(records: PersonalRecords, exercise: Exercise, unit: WeightUnit) {
  const numbers: { label: string; value: string; unit: string }[] = [];
  const loadLabel = LOAD_RECORD_LABEL[exercise.loadType];
  if (records.loadKg !== null && loadLabel) numbers.push({ label: loadLabel, value: formatWeight(records.loadKg, unit), unit });
  if (records.estimatedOneRepMaxKg !== null)
    numbers.push({ label: "Estimated 1RM", value: formatWeight(records.estimatedOneRepMaxKg, unit), unit });
  if (records.sessionVolumeKg !== null) numbers.push({ label: "Session volume", value: formatWeight(records.sessionVolumeKg, unit), unit });
  if (records.holdSeconds !== null) numbers.push({ label: "Longest hold", value: String(records.holdSeconds), unit: "s" });
  if (records.distanceKm !== null)
    numbers.push({ label: "Longest distance", value: formatDistanceAmount(records.distanceKm, unit), unit: distanceUnitFor(unit) });
  return numbers;
}

/**
 * An Exercise's progress: its Estimated 1RM over time and its Personal Records, for its Load Type now. Sets logged under another
 * Load Type stay in History as logged and are not mixed in.
 */
export function ExerciseProgress({ exercise }: { exercise: Exercise }) {
  const api = useAppData();
  const unit = api.getWeightUnit() ?? "kg";
  const history = api.getExerciseHistory(exercise.id);
  const { loadType } = exercise;
  const records = personalRecords(history, loadType);
  const numbers = numbersOf(records, exercise, unit);
  const series = estimatedOneRepMaxSeries(history, loadType);
  const otherLoadTypes = [
    ...new Set(history.filter((p) => p.loadType !== loadType && p.setLogs.some(isHardSet)).map((p) => LOAD_TYPE_LABELS[p.loadType])),
  ];
  // A bodyweight or assisted set moves the body weight too, so without it there is no Estimated 1RM or volume to give.
  const needsBodyWeight =
    (loadType === "bodyweight" || loadType === "assisted") &&
    history.some((p) => p.loadType === loadType && p.bodyWeightKg === null && p.setLogs.some(isHardSet));

  return (
    <View className="mt-4 gap-3">
      {measureFor(loadType) === "reps" && records.repsAtLoad.length > 0 && (
        <Card testID="estimated-one-rep-max">
          <SectionHeader title="Estimated 1RM" />
          {series.length > 0 ? (
            <OneRepMaxChart points={series} unit={unit} />
          ) : (
            <Note>
              {needsBodyWeight ? "Needs your body weight, which is not known." : "None yet: it needs a Hard Set of 12 reps or fewer."}
            </Note>
          )}
        </Card>
      )}
      <Card testID="personal-records">
        <SectionHeader title="Personal Records" />
        {numbers.length === 0 && <Note>None yet: they come from the Hard Sets of finished Sessions.</Note>}
        <View className="flex-row flex-wrap justify-between gap-3">
          {numbers.map((n) => (
            <NumberDisplay key={n.label} label={n.label} value={n.value} unit={n.unit} size="title" highlight />
          ))}
        </View>
        {records.repsAtLoad.length > 0 && (
          <View>
            <Text className="font-body text-caption text-text-muted">Most reps at each load</Text>
            {records.repsAtLoad.map((at) => (
              <ListRow
                key={at.loadKg}
                title={loadText(at.loadKg, loadType, unit)}
                trailing={<Text className="font-display text-heading text-accent">{repsText(at.reps)}</Text>}
              />
            ))}
          </View>
        )}
        {needsBodyWeight && <Note>Estimated 1RM and Session volume count only Sessions with a known body weight.</Note>}
        {otherLoadTypes.length > 0 && (
          <Note>{`Sets logged as ${otherLoadTypes.join(", ")} are not counted here. History shows them as logged.`}</Note>
        )}
      </Card>
    </View>
  );
}
