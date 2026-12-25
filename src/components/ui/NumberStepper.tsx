import * as Haptics from "expo-haptics";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { colors, LARGE_TOUCH_TARGET } from "../../theme";
import { Icon } from "./Icon";
import { TypedNumber } from "./NumberDisplay";

/** The number at full size, in dp, and how wide a digit is of it. */
const FULL_SIZE = 64;
/** And where there is no room for that. */
const COMPACT_SIZE = 40;
const DIGIT_WIDTH = 0.62;
/** What the row takes beside the number: the screen's edges and the two steppers. */
const AROUND = 32 + 2 * LARGE_TOUCH_TARGET + 8;

/**
 * One number of the set to do, as large as fits, between a − and a + that are pressed with a sweaty thumb. A tap on the number types
 * it. `unit` says under it what it is; `label` and `name` name the field and the steppers, e.g. "Increase Load (kg) set 2 Bench Press".
 */
export function NumberStepper({
  label,
  name,
  unit,
  value,
  compact = false,
  onChangeText,
  onStep,
}: {
  label: string;
  name: string;
  unit: string;
  value: string;
  /** As high as its steppers, over the keyboard of a short phone. */
  compact?: boolean;
  onChangeText: (text: string) => void;
  onStep: (direction: "up" | "down") => void;
}) {
  const { width } = useWindowDimensions();
  const size = Math.min(compact ? COMPACT_SIZE : FULL_SIZE, Math.floor((width - AROUND) / (Math.max(3, value.length) * DIGIT_WIDTH)));
  const step = (direction: "up" | "down") => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${direction === "up" ? "Increase" : "Decrease"} ${label} ${name}`}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onStep(direction);
      }}
      style={{ minHeight: LARGE_TOUCH_TARGET, minWidth: LARGE_TOUCH_TARGET }}
      className="items-center justify-center rounded-control bg-surface-raised active:opacity-80"
    >
      <Icon name={direction === "up" ? "plus" : "minus"} size={28} color={colors.text} />
    </Pressable>
  );
  return (
    <View className="flex-row items-center">
      {step("down")}
      <View className="flex-1">
        <TypedNumber
          accessibleName={`${label} ${name}`}
          value={value}
          onChangeText={onChangeText}
          fontSize={size}
          className="px-0 py-0 text-center font-display text-display text-text"
        />
        <Text className="text-center font-strong text-caption text-text-muted">{unit}</Text>
      </View>
      {step("up")}
    </View>
  );
}
