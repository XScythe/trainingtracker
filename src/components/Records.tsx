import { useState } from "react";
import { Text, View } from "react-native";
import type { HeldRecord, ExerciseRecords } from "../domain/exercise-records";
import type { LoadType } from "../domain/exercise-enrichment";
import { measureFor } from "../domain/set-prescription";
import { formatDistance, km, type WeightUnit } from "../domain/units";
import { colors } from "../theme";
import { ExerciseProgress } from "./ExerciseProgress";
import { ExerciseThumb } from "./ExercisePhoto";
import { LOAD_RECORD_LABEL, loadText, repsText } from "./recordFormat";
import { formatDate, monthText } from "./sessionFormat";
import { EmptyState } from "./ui/EmptyState";
import { Icon, type IconName } from "./ui/Icon";
import { PressArea } from "./ui/PressArea";
import { SectionHeader } from "./ui/SectionHeader";

const MOST_LABEL = { reps: "Most reps", seconds: "Longest hold", km: "Longest distance" } as const;
const MOST_ICON = { reps: "repeat", seconds: "timer-outline", km: "map-marker-distance" } as const;

const amountText = ({ amount }: HeldRecord, loadType: LoadType, unit: WeightUnit) => {
  const measure = measureFor(loadType);
  return measure === "reps" ? repsText(amount) : measure === "seconds" ? `${amount} s` : formatDistance(km(amount), unit);
};
/** The load a set was done with, or nothing for one of the body alone. */
const withLoad = ({ loadKg }: HeldRecord, loadType: LoadType, unit: WeightUnit) =>
  loadKg === null || (loadKg === 0 && loadType !== "assisted") ? null : loadText(loadKg, loadType, unit);

/** One Personal Record: what it is of, its number, and what it was done with. A trophy says that it surpassed an earlier one. */
function Held({ icon, value, beside, surpassed }: { icon: IconName; value: string; beside: string | null; surpassed: boolean }) {
  return (
    <View className="flex-1 flex-row items-center gap-2">
      <Icon name={surpassed ? "trophy" : icon} size={18} color={colors[surpassed ? "accent" : "text-muted"]} />
      <View className="shrink flex-row flex-wrap items-baseline gap-x-1">
        <Text style={{ fontVariant: ["tabular-nums"] }} className="font-strong text-row text-text">
          {value}
        </Text>
        {beside !== null && <Text className="font-body text-caption text-text-muted">{beside}</Text>}
      </View>
    </View>
  );
}

/**
 * The heaviest load and the most reps of every Exercise, by the month the newer of the two was set, the newest first. A press opens the
 * Exercise's other Personal Records under it.
 */
export function Records({
  records,
  nameOf,
  unit,
}: {
  records: readonly ExerciseRecords[];
  /** With its Load Type, where the Exercise has another to tell it from. */
  nameOf: (one: ExerciseRecords) => string;
  unit: WeightUnit;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  if (records.length === 0) return <EmptyState icon="trophy-outline" title="No Personal Records yet" />;
  return (
    <View className="gap-2">
      {records.map((one, i) => {
        const { exerciseId, loadType, weight, most, newestAt } = one;
        const key = `${exerciseId}:${loadType}`;
        const month = monthText(newestAt);
        const before = records[i - 1];
        const measure = measureFor(loadType);
        const mostText = amountText(most, loadType, unit);
        const mostWith = withLoad(most, loadType, unit);
        const said = [
          nameOf(one),
          ...(weight
            ? [
                `${LOAD_RECORD_LABEL[loadType] ?? "Heaviest load"} ${loadText(weight.loadKg!, loadType, unit)} for ${amountText(weight, loadType, unit)}, ${formatDate(weight.startedAt)}`,
              ]
            : []),
          `${MOST_LABEL[measure]} ${mostText}${mostWith ? ` with ${mostWith}` : ""}, ${formatDate(most.startedAt)}`,
        ].join(". ");
        return (
          <View key={key} className="gap-2">
            {(!before || monthText(before.newestAt) !== month) && <SectionHeader title={month} />}
            <PressArea
              testID="exercise-records"
              accessibilityLabel={said}
              expanded={open.has(key)}
              onPress={() => setOpen(new Set(open.has(key) ? [...open].filter((k) => k !== key) : [...open, key]))}
              className="flex-row items-center gap-3 py-2"
            >
              <ExerciseThumb exerciseId={exerciseId} size="small" />
              <View className="flex-1 gap-1">
                <Text numberOfLines={2} className="font-strong text-body text-text">
                  {nameOf(one)}
                </Text>
                <View className="flex-row gap-3">
                  {weight && (
                    <Held
                      icon="weight-lifter"
                      value={loadText(weight.loadKg!, loadType, unit)}
                      beside={`× ${amountText(weight, loadType, unit).replace(/ reps?$/, "")}`}
                      surpassed={weight.surpassed}
                    />
                  )}
                  <Held icon={MOST_ICON[measure]} value={mostText} beside={mostWith && `× ${mostWith}`} surpassed={most.surpassed} />
                </View>
              </View>
              <Icon name={open.has(key) ? "chevron-up" : "chevron-down"} color={colors["text-muted"]} />
            </PressArea>
            {open.has(key) && <ExerciseProgress exerciseId={exerciseId} loadType={loadType} />}
          </View>
        );
      })}
    </View>
  );
}
