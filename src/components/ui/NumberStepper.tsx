import * as Haptics from "expo-haptics";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { colors, TOUCH_TARGET } from "../../theme";
import { Icon } from "./Icon";
import { TypedNumber } from "./NumberDisplay";

/** The number at full size, in dp, and how wide a digit is of it. */
const FULL_SIZE = 56;
/** And where there is no room for that. */
const COMPACT_SIZE = 40;
const DIGIT_WIDTH = 0.62;
/** What stands beside the numbers of two tiles in a row: the screen's edges, the gap between them and their own padding. */
const AROUND = 32 + 8 + 2 * 16;

/**
 * One number of the set to do as a tile: under what it is, `unit`, as large as fits half the screen, over a − and a +
 * as wide as the tile. A tap on the number types it. Where it is `compact` the unit stands between the steppers; `label` and `name` name the field and the steppers, e.g. "Increase Load (kg) set 2 Bench Press".
 */
export function NumberStepper({
  label,
  name,
  unit,
  value,
  digits = value.length,
  compact = false,
  onChangeText,
  onStep,
}: {
  label: string;
  name: string;
  unit: string;
  value: string;
  /** The longest number in its row, so that the tiles in it are written in one size. */
  digits?: number;
  /** Less high, over the keyboard of a short phone. */
  compact?: boolean;
  onChangeText: (text: string) => void;
  onStep: (direction: "up" | "down") => void;
}) {
  const { width } = useWindowDimensions();
  const size = Math.min(compact ? COMPACT_SIZE : FULL_SIZE, Math.floor((width - AROUND) / 2 / (Math.max(3, digits) * DIGIT_WIDTH)));
  const step = (direction: "up" | "down") => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${direction === "up" ? "Increase" : "Decrease"} ${label} ${name}`}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onStep(direction);
      }}
      style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET }}
      className={`items-center justify-center rounded-control bg-surface-raised active:opacity-80 ${compact ? "" : "flex-1"}`}
    >
      <Icon name={direction === "up" ? "plus" : "minus"} size={24} color={colors.text} />
    </Pressable>
  );
  const measure = (className: string) => (
    <Text numberOfLines={1} adjustsFontSizeToFit className={`text-center font-strong text-body text-text-muted ${className}`}>
      {unit}
    </Text>
  );
  return (
    <View className="flex-1 rounded-card bg-surface p-2">
      {!compact && measure("pt-1")}
      <TypedNumber
        accessibleName={`${label} ${name}`}
        value={value}
        onChangeText={onChangeText}
        fontSize={size}
        className="px-0 py-0 text-center font-display text-display text-text"
      />
      <View className="flex-row items-center gap-2">
        {step("down")}
        {compact && measure("flex-1")}
        {step("up")}
      </View>
    </View>
  );
}
