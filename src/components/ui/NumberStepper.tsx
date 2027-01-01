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
/** As in "62.5", so that a step from 60 does not change the size. */
const USUAL_DIGITS = 4;
/** What stands beside the numbers of two tiles in a row: the screen's edges, the gap between them and their own padding. */
const AROUND = 32 + 8 + 2 * 16;
/** Beside its − and +: the number at full size, and what stands beside two such tiles in a row, and between them. */
const BESIDE_SIZE = 32;
const BESIDE_AROUND = 12;
const BESIDE_GAP = 4;

/**
 * One number of the set to do as a tile: under what it is, `unit`, as large as fits half the screen, over a − and a +
 * as wide as the tile. A tap on the number types it. `label` and `name` name the field and the steppers, e.g. "Increase Load (kg) set 2 Bench Press".
 * `beside` has − and + at its sides instead, for a tile there is no height for; `tiles` says how many share its row.
 */
export function NumberStepper({
  label,
  name,
  unit,
  value,
  digits = value.length,
  compact = false,
  beside = false,
  tiles = 2,
  dim = false,
  onChangeText,
  onFocus,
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
  beside?: boolean;
  tiles?: number;
  /** Of an Exercise not being done. */
  dim?: boolean;
  onChangeText: (text: string) => void;
  onFocus?: () => void;
  onStep: (direction: "up" | "down") => void;
}) {
  const { width } = useWindowDimensions();
  const most = beside ? BESIDE_SIZE : compact ? COMPACT_SIZE : FULL_SIZE;
  const room = beside ? (width - BESIDE_AROUND - (tiles - 1) * BESIDE_GAP) / tiles - 2 * TOUCH_TARGET : (width - AROUND) / 2;
  const size = Math.min(most, Math.floor(room / (Math.max(USUAL_DIGITS, digits) * DIGIT_WIDTH)));
  const step = (direction: "up" | "down") => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${direction === "up" ? "Increase" : "Decrease"} ${label} ${name}`}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onStep(direction);
      }}
      style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET }}
      className={`items-center justify-center rounded-control bg-surface-raised active:opacity-80 ${beside ? "" : "flex-1"}`}
    >
      <Icon name={direction === "up" ? "plus" : "minus"} size={24} color={colors.text} />
    </Pressable>
  );
  return (
    <View testID={beside ? "stepper-beside" : "stepper-under"} className={`flex-1 rounded-card bg-surface ${beside ? "pt-0.5" : "p-2"}`}>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        className={`text-center font-strong text-text-muted ${compact || beside ? "text-caption" : "pt-1 text-body"}`}
      >
        {unit}
      </Text>
      {/* The number keeps its place among these as − and + move, so that a field being typed in stays. */}
      <View className={beside ? "flex-row items-center" : ""}>
        {beside && step("down")}
        {/* As high for a small number as for a large one: what is above the tile stays where it is. */}
        <View style={{ minHeight: Math.ceil(most * 1.05) }} className={`justify-center ${beside ? "flex-1" : ""}`}>
          <TypedNumber
            accessibleName={`${label} ${name}`}
            value={value}
            onChangeText={onChangeText}
            onFocus={onFocus}
            fontSize={size}
            className={`px-0 py-0 text-center font-display text-display ${dim ? "text-text-muted" : "text-text"}`}
          />
        </View>
        {beside && step("up")}
      </View>
      {!beside && (
        <View className="flex-row items-center gap-2">
          {step("down")}
          {step("up")}
        </View>
      )}
    </View>
  );
}
