import { Text, View } from "react-native";
import { formatWeight, kg, type Kg, type WeightUnit } from "../../domain/units";
import { ProgressBar } from "../ui/ProgressBar";
import { restText } from "../SetPrescriptionForm";
import { useNow } from "./useNow";

/** Hours only once there is one, e.g. "42:07" and "1:02:07". */
const elapsedText = (seconds: number) =>
  seconds < 3600 ? restText(seconds) : `${Math.floor(seconds / 3600)}:${restText(seconds % 3600).padStart(5, "0")}`;

/** The volume so far against last time's at the same point, e.g. "+120 kg vs last time". */
export const aheadText = (aheadKg: Kg, unit: WeightUnit) => {
  const size = formatWeight(kg(Math.abs(aheadKg)), unit);
  return size === "0" ? "level with last time" : `${aheadKg > 0 ? "+" : "−"}${size} ${unit} vs last time`;
};

/** Its own component, so that a second passing draws nothing but itself. */
export function Elapsed({ since, beat }: { since: number; beat: number }) {
  const seconds = Math.max(0, Math.floor((useNow(beat) - since) / 1000));
  const text = elapsedText(seconds);
  return (
    <Text
      testID="session-elapsed"
      accessibilityLabel={`Session time ${text}`}
      style={{ fontVariant: ["tabular-nums"] }}
      className="font-display text-row text-text"
    >
      {text}
    </Text>
  );
}

/**
 * Where the live Session stands, one line above what scrolls: its time, the sets done of those planned, and how its volume compares
 * with what the same sets moved last time. `aheadKg` is null while there is nothing to compare.
 */
export function SessionProgress({
  startedAt,
  beat,
  done,
  planned,
  aheadKg,
  unit,
}: {
  startedAt: number;
  /** The moment its clock turns over at, in whole seconds: the rest's end during one, so that both clocks turn over together. */
  beat: number;
  done: number;
  planned: number;
  aheadKg: Kg | null;
  unit: WeightUnit;
}) {
  return (
    <View testID="session-progress" className="gap-2 bg-surface px-4 py-2">
      <View className="flex-row items-baseline gap-4">
        <Elapsed since={startedAt} beat={beat} />
        <Text testID="session-sets" style={{ fontVariant: ["tabular-nums"] }} className="font-body text-caption text-text-muted">
          {`${done} of ${planned} ${planned === 1 ? "set" : "sets"}`}
        </Text>
        <Text
          testID="session-ahead"
          numberOfLines={1}
          adjustsFontSizeToFit
          className={`flex-1 text-right font-body text-caption ${aheadKg !== null && aheadKg > 0 ? "text-accent" : "text-text-muted"}`}
        >
          {aheadKg === null ? "" : aheadText(aheadKg, unit)}
        </Text>
      </View>
      <ProgressBar value={planned === 0 ? 0 : done / planned} />
    </View>
  );
}
