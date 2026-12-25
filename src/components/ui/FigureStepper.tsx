import * as Haptics from "expo-haptics";
import { Pressable, Text, View } from "react-native";
import { colors, TOUCH_TARGET } from "../../theme";
import { Icon } from "./Icon";
import { TypedNumber } from "./NumberDisplay";

/** The room between the buttons at 320 dp, and how wide a digit is of its size. */
const ROOM = 136;
const DIGIT_WIDTH = 0.62;

const SIZES = { large: { font: 56, scale: "text-display" }, small: { font: 32, scale: "text-title" } };

/**
 * A number between its − and its +, close enough to be one thing, with its unit under it. `large` is the number a screen is about,
 * `small` one that goes with it, so that both are pressed at the same place. A tap on the number types it; blank, it shows a dash.
 * `label` is the accessible name of the number and, after "Increase" and "Decrease", of the buttons.
 */
export function FigureStepper({
  label,
  unit,
  value,
  size = "large",
  onChangeText,
  onStep,
}: {
  label: string;
  unit: string;
  value: string;
  size?: keyof typeof SIZES;
  onChangeText: (text: string) => void;
  onStep: (direction: "up" | "down") => void;
}) {
  const { font, scale } = SIZES[size];
  const step = (direction: "up" | "down") => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${direction === "up" ? "Increase" : "Decrease"} ${label}`}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onStep(direction);
      }}
      style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET }}
      className="items-center justify-center rounded-full bg-surface-raised active:opacity-80"
    >
      <Icon name={direction === "up" ? "plus" : "minus"} color={colors.text} />
    </Pressable>
  );
  return (
    <View className="w-full max-w-72 flex-row items-center gap-2 self-center">
      {step("down")}
      <View className="flex-1">
        <TypedNumber
          accessibleName={label}
          value={value}
          onChangeText={onChangeText}
          fontSize={Math.min(font, Math.floor(ROOM / (Math.max(3, value.length) * DIGIT_WIDTH)))}
          className={`px-0 py-0 text-center font-display text-text ${scale}`}
        />
        <Text className="text-center font-strong text-caption text-text-muted">{unit}</Text>
      </View>
      {step("up")}
    </View>
  );
}
