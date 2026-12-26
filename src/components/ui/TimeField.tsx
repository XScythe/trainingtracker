import { Text, View } from "react-native";
import { DAY_MINUTES } from "../../domain/training-days";
import { BUTTON_HEIGHT } from "../../theme";
import { Stepper } from "./NumberField";

const HOUR = 60;
const MINUTES_STEP = 15;
/** Two steppers and room for two digits of the largest text size: narrower than two of these, the hour stands above the minutes. */
const PART_WIDTH = 2 * BUTTON_HEIGHT + 48;

function Part({ label, text, onStep }: { label: string; text: string; onStep: (by: 1 | -1) => void }) {
  return (
    <View style={{ minWidth: PART_WIDTH }} className="flex-1 gap-1">
      <Text className="font-body text-caption text-text-muted">{label}</Text>
      <View className="flex-row items-center">
        <Stepper label={`Decrease ${label}`} icon="minus" onPress={() => onStep(-1)} />
        <Text
          accessibilityLabel={`${label} ${text}`}
          accessibilityLiveRegion="polite"
          numberOfLines={1}
          style={{ fontVariant: ["tabular-nums"] }}
          className="flex-1 text-center font-display text-heading text-text"
        >
          {text}
        </Text>
        <Stepper label={`Increase ${label}`} icon="plus" onPress={() => onStep(1)} />
      </View>
    </View>
  );
}

/**
 * A time of day in minutes after midnight, on a 24 hour clock: the hour and the quarter of an hour, each with − and +. It goes on past
 * midnight either way, so that every time is a few presses away.
 */
export function TimeField({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const move = (by: number) => onChange((value + by + DAY_MINUTES) % DAY_MINUTES);
  const text = (n: number) => String(n).padStart(2, "0");
  return (
    <View className="flex-row flex-wrap gap-2">
      <Part label="Hour" text={text(Math.floor(value / HOUR))} onStep={(by) => move(by * HOUR)} />
      <Part label="Minutes" text={text(value % HOUR)} onStep={(by) => move(by * MINUTES_STEP)} />
    </View>
  );
}
