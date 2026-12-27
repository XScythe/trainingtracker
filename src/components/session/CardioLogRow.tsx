import type { ReactNode } from "react";
import { Text, View } from "react-native";
import type { CardioLog } from "../../data/sessions";
import { formatDuration } from "../../domain/cardio-log";
import { distanceUnitFor, formatDistance, type WeightUnit } from "../../domain/units";
import { cardioLogText } from "../sessionFormat";
import { SectionHeader } from "../ui/SectionHeader";

/** A Cardio Log in the set table's shape: its name, the columns, and one row of what was recorded; `actions` stand beside the name. */
export function CardioLogRow({ log, unit, actions }: { log: CardioLog; unit: WeightUnit; actions: ReactNode }) {
  // Without its unit: the column says it.
  const distance = log.distanceKm === null ? "–" : formatDistance(log.distanceKm, unit).replace(/ .*/, "");
  return (
    <View className="gap-1">
      <SectionHeader title={log.exerciseName ?? log.exerciseId} action={<View className="flex-row gap-2">{actions}</View>} />
      <View testID="cardio-log" accessible accessibilityLabel={cardioLogText(log, unit)} className="gap-1">
        <View className="flex-row gap-1">
          {["Time", distanceUnitFor(unit), "Intensity"].map((heading) => (
            <Text key={heading} className="flex-1 text-center font-body text-caption uppercase text-text-muted">
              {heading}
            </Text>
          ))}
        </View>
        <View className="min-h-11 flex-row items-center gap-1">
          {[formatDuration(log.durationSeconds), distance, log.intensity].map((value, i) => (
            <Text key={i} style={{ fontVariant: ["tabular-nums"] }} className="flex-1 text-center font-display text-row text-text">
              {value}
            </Text>
          ))}
        </View>
      </View>
    </View>
  );
}
