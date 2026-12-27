import { Text, View } from "react-native";
import { colors } from "../../theme";
import { Icon, type IconName } from "./Icon";
import { NumberDisplay } from "./NumberDisplay";

/** How much there is of something, on a bar with the range it should be in marked on it: `warning` past the range. */
function RangeBar({ value, range, overIsFine }: { value: number; range: { min: number; max: number }; overIsFine: boolean }) {
  const end = Math.max(range.max, value, 1);
  const at = (amount: number) => `${(Math.max(0, amount) / end) * 100}%` as const;
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" className="h-2 overflow-hidden rounded-full bg-surface-raised">
      <View style={{ left: at(range.min), width: at(range.max - range.min) }} className="absolute inset-y-0 bg-accent/30" />
      <View style={{ width: at(value) }} className={`h-2 rounded-full ${value > range.max && !overIsFine ? "bg-warning" : "bg-accent"}`} />
    </View>
  );
}

/**
 * One line of a list of amounts to be compared at a glance: its name, a bar, and the number. `range` marks on the bar where the amount
 * should be; without one the bar is as full as `value` is of the most there is, `most`. It is one element to a screen reader, which says
 * `accessibilityLabel`.
 */
export function BarRow({
  label,
  detail,
  detailIcon,
  text,
  unit,
  value,
  range,
  most = 1,
  overIsFine = false,
  accessibilityLabel,
  testID,
}: {
  label: string;
  /** A short second line under the name. */
  detail?: string | undefined;
  /** A sign before it, where the detail is only a number. */
  detailIcon?: IconName;
  /** The amount in figures. */
  text: string;
  unit?: string | undefined;
  value: number;
  range?: { min: number; max: number } | undefined;
  most?: number;
  /** Where more than the range is no fault. */
  overIsFine?: boolean;
  accessibilityLabel: string;
  testID?: string;
}) {
  return (
    <View testID={testID} accessible accessibilityLabel={accessibilityLabel} className="min-h-9 flex-row items-center gap-3">
      <View className="w-28">
        <Text className="font-body text-body text-text">{label}</Text>
        {detail !== undefined && (
          <View className="flex-row items-center gap-1">
            {detailIcon && <Icon name={detailIcon} size={14} color={colors["text-muted"]} />}
            <Text className="flex-1 font-body text-caption text-text-muted">{detail}</Text>
          </View>
        )}
      </View>
      <View className="flex-1">
        <RangeBar value={value} range={range ?? { min: Math.max(most, 1e-9), max: Math.max(most, 1e-9) }} overIsFine={overIsFine} />
      </View>
      <View className="min-w-12">
        <NumberDisplay value={text} unit={unit} size="row" align="end" />
      </View>
    </View>
  );
}
