import { View } from "react-native";
import type { SessionReport, TotalsChange, Verdict } from "../domain/session-report";
import { formatWeight, kg, type WeightUnit } from "../domain/units";
import { colors } from "../theme";
import { ChangeMark } from "./ChangeMark";
import { formatDuration } from "./sessionFormat";
import { Icon, type IconName } from "./ui/Icon";
import { NumberDisplay } from "./ui/NumberDisplay";

/** One total under its icon, with how much more or less it is than last time; `width` is its share of the row. */
function Total({
  icon,
  testID,
  label,
  value,
  unit,
  by,
  change,
  neutral = false,
  width,
}: {
  icon: IconName;
  testID: string;
  label: string;
  value: string;
  unit?: string;
  /** Null without a last time to compare with. */
  by: number | null;
  change: (by: number) => string;
  neutral?: boolean;
  width: number;
}) {
  const verdict: Verdict = by === null || by === 0 ? "same" : by > 0 ? "better" : "worse";
  const text = by === null ? "" : change(Math.abs(by));
  return (
    <View style={{ flex: width }} className="items-center gap-1">
      <Icon name={icon} size={20} color={colors["text-muted"]} />
      <NumberDisplay testID={testID} size="title" label={label} value={value} unit={unit} />
      {by !== null && (
        <ChangeMark
          testID={`${testID}-change`}
          verdict={verdict}
          neutral={neutral}
          text={verdict === "same" ? undefined : text}
          accessibilityLabel={
            verdict === "same" ? `${label} same as last time` : `${label} ${text} ${verdict === "better" ? "more" : "less"} than last time`
          }
        />
      )}
    </View>
  );
}

/** The three numbers of a finished Session, against the one before it where there is one. */
export function SessionTotals({ report, change, unit }: { report: SessionReport; change: TotalsChange | null; unit: WeightUnit }) {
  // What does not show in the figure, a few seconds or a few grams, is no change.
  const minutes = change === null || change.durationMs === null ? null : Math.round(change.durationMs / 60_000) * 60_000;
  const volumeKg = change && (formatWeight(kg(Math.abs(change.volumeKg)), unit) === "0" ? 0 : change.volumeKg);
  return (
    <View className="flex-row gap-2 py-2">
      {report.durationMs !== null && (
        <Total
          icon="timer-outline"
          testID="report-duration"
          label="Duration"
          value={formatDuration(report.durationMs)}
          by={minutes}
          change={formatDuration}
          neutral
          width={1}
        />
      )}
      <Total
        icon="dumbbell"
        testID="report-hard-sets"
        label="Hard Sets"
        value={String(report.hardSets)}
        by={change && change.hardSets}
        change={String}
        width={0.9}
      />
      <Total
        icon="weight"
        testID="report-volume"
        label="Total volume"
        value={formatWeight(report.volumeKg, unit)}
        unit={unit}
        by={volumeKg}
        change={(by) => `${formatWeight(kg(by), unit)} ${unit}`}
        width={1.3}
      />
    </View>
  );
}
