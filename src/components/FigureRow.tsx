import { Text, View } from "react-native";
import type { Verdict } from "../domain/session-report";
import { ChangeMark } from "./ChangeMark";

/** What a figure is, with its unit beside it, once, so that figures stand alone in their columns. */
export function MeasureLabel({ label, unit }: { label: string; unit?: string | undefined }) {
  return (
    <View className="flex-row flex-wrap items-baseline gap-x-1">
      <Text className="font-body text-caption text-text">{label}</Text>
      {unit !== undefined && <Text className="font-body text-caption text-text-muted">{unit}</Text>}
    </View>
  );
}

/** One figure of a report as it is shown and as it is read out. */
export interface Figure {
  label: string;
  unit?: string | undefined;
  value: string;
  /** Against last time or the record before; none where there is nothing to compare with. */
  verdict?: Verdict;
  /** By how much, in the unit of the figure; left out where it is too little to show. */
  change?: string | undefined;
  /** All of it in words, e.g. "Heaviest load: 62.5 kg, was 60 kg". */
  text: string;
}

/**
 * A figure on a report's grid: its name on the left, the figure to the right against one edge, and in a column of its own an arrow
 * with how much it changed, so that a glance down the arrows says better, same or worse.
 */
export function FigureRow({ figure: { label, unit, value, verdict, change, text }, testID }: { figure: Figure; testID: string }) {
  return (
    <View testID={testID} accessible accessibilityLabel={text} className="min-h-8 flex-row items-center gap-3">
      <View className="flex-1">
        <MeasureLabel label={label} unit={unit} />
      </View>
      <Text style={{ fontVariant: ["tabular-nums"] }} className="text-right font-display text-heading text-text">
        {value}
      </Text>
      <View className="min-w-16 items-start">{verdict && <ChangeMark verdict={verdict} text={change} />}</View>
    </View>
  );
}
