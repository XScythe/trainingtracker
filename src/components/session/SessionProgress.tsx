import { Text, useWindowDimensions, View } from "react-native";
import type { SessionLength } from "../../domain/session-length";
import { formatVolume, kg, type Kg, type WeightUnit } from "../../domain/units";
import { ChangeMark } from "../ChangeMark";
import { PressArea } from "../ui/PressArea";
import { ProgressBar } from "../ui/ProgressBar";
import { Elapsed, useSessionTime } from "./SessionTime";

/** The volume so far against last time's at the same point, e.g. "+120 kg vs last time". */
export const aheadText = (aheadKg: Kg, unit: WeightUnit) => {
  const size = formatVolume(kg(Math.abs(aheadKg)), unit);
  return size === "0" ? "level with last time" : `${aheadKg > 0 ? "+" : "−"}${size} ${unit} vs last time`;
};

/** The same as an arrow with how much. */
function Ahead({ aheadKg, unit }: { aheadKg: Kg; unit: WeightUnit }) {
  const size = formatVolume(kg(Math.abs(aheadKg)), unit);
  const same = size === "0";
  return (
    <ChangeMark
      testID="session-ahead"
      verdict={same ? "same" : aheadKg > 0 ? "better" : "worse"}
      text={same ? undefined : `${size} ${unit}`}
      accessibilityLabel={aheadText(aheadKg, unit)}
    />
  );
}

/** What "1h 25m" takes behind its clock, in dp at the usual text size: what stands beside the time does not move as it grows. */
const ELAPSED_WIDTH = 84;

/**
 * Where the live Session stands, one line above what scrolls: its time, the sets done of those planned, and how its volume compares
 * with what the same sets moved last time. `aheadKg` is null while there is nothing to compare. A press tells more of the time.
 */
export function SessionProgress({
  startedAt,
  beat,
  done,
  planned,
  aheadKg,
  unit,
  length,
  onPress,
}: {
  startedAt: number;
  /** The moment its clock turns over at, in whole seconds: the rest's end during one, so that both clocks turn over together. */
  beat: number;
  done: number;
  planned: number;
  aheadKg: Kg | null;
  unit: WeightUnit;
  length: SessionLength;
  onPress: () => void;
}) {
  const { fontScale } = useWindowDimensions();
  const { seconds, pace, spoken } = useSessionTime(length, startedAt, beat);
  const sets = `${done} of ${planned} ${planned === 1 ? "set" : "sets"}`;
  return (
    <PressArea
      testID="session-progress"
      accessibilityLabel={[spoken, sets, ...(aheadKg === null ? [] : [aheadText(aheadKg, unit)])].join(", ")}
      className="gap-2 bg-surface px-4 py-2"
      onPress={onPress}
    >
      <View className="flex-row items-baseline gap-4">
        <View style={{ minWidth: ELAPSED_WIDTH * fontScale }}>
          <Elapsed seconds={seconds} pace={pace} />
        </View>
        <Text
          testID="session-sets"
          accessibilityLabel={sets}
          style={{ fontVariant: ["tabular-nums"] }}
          className="font-strong text-body text-text-muted"
        >
          {`${done}/${planned}`}
        </Text>
        <View className="flex-1" />
        {aheadKg !== null && <Ahead aheadKg={aheadKg} unit={unit} />}
      </View>
      <ProgressBar value={planned === 0 ? 0 : done / planned} />
    </PressArea>
  );
}
