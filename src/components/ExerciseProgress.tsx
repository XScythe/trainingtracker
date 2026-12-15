import { Text, View } from "react-native";
import type { LoadType } from "../domain/exercise-enrichment";
import { estimatedOneRepMaxSeries, noEstimateReason, personalRecords, type PersonalRecords } from "../domain/personal-records";
import { isHardSet } from "../domain/progression";
import { measureFor } from "../domain/set-prescription";
import { formatDistanceAmount, distanceUnitFor, formatWeight, type WeightUnit } from "../domain/units";
import { useAppData } from "./AppDataProvider";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { OneRepMaxChart } from "./OneRepMaxChart";
import { LOAD_RECORD_LABEL, loadText, repsText } from "./recordFormat";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { NumberDisplay } from "./ui/NumberDisplay";
import { SectionHeader } from "./ui/SectionHeader";

/** Explains the records beside it; a section with nothing to show is an `EmptyState`. */
const Note = ({ children }: { children: string }) => <Text className="font-body text-body text-text-muted">{children}</Text>;

const NO_ESTIMATE = {
  "body-weight": "It needs your body weight, which is not known.",
  reps: "It needs a Hard Set of 12 reps or fewer.",
  load: "It needs a Hard Set of 12 reps or fewer with a load above 0.",
};

/** The records that are one number, each with its label and unit. */
function numbersOf(records: PersonalRecords, loadType: LoadType, unit: WeightUnit) {
  const numbers: { label: string; value: string; unit: string }[] = [];
  const loadLabel = LOAD_RECORD_LABEL[loadType];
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
 * An Exercise's progress under one Load Type: its Estimated 1RM over time and its Personal Records. Sets logged under another
 * Load Type stay in History as logged and are not mixed in.
 */
export function ExerciseProgress({ exerciseId, loadType }: { exerciseId: string; loadType: LoadType }) {
  const api = useAppData();
  const unit = api.getWeightUnit() ?? "kg";
  const history = api.getExerciseHistory(exerciseId);
  const records = personalRecords(history, loadType);
  const numbers = numbersOf(records, loadType, unit);
  const series = estimatedOneRepMaxSeries(history, loadType);
  const noEstimate = noEstimateReason(history, loadType);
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
          {noEstimate === null ? (
            <OneRepMaxChart points={series} unit={unit} />
          ) : (
            <EmptyState title="No Estimated 1RM yet" message={NO_ESTIMATE[noEstimate]} />
          )}
        </Card>
      )}
      <Card testID="personal-records">
        <SectionHeader title="Personal Records" />
        {numbers.length === 0 && (
          <EmptyState
            title="No Personal Records yet"
            message={`They come from the Hard Sets ${loadType === "distance" ? "and Cardio Log distances " : ""}of finished Sessions.`}
          />
        )}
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
