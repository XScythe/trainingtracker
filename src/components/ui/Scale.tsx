import { Pressable, Text, View } from "react-native";
import { colors, TOUCH_TARGET } from "../../theme";
import { Icon, type IconName } from "./Icon";

export interface Stage<Value> {
  value: Value;
  /** On the stage itself, for a number; a stage without one is named by the line under the bar. */
  text?: string;
  /** A sign everybody knows, such as a face; or one that goes with `text`. */
  icon?: IconName | undefined;
  accessibilityLabel: string;
}

const TONES = { tonal: "bg-tonal", chosen: "bg-chosen", info: "bg-info", accent: "bg-accent", warning: "bg-warning", danger: "bg-danger" };

/** How tall the first of the rising bars is, as a part of the last. */
const LOWEST = 0.25;

/**
 * A question answered by how far along a bar the answer is: stages of equal width in one bar, one press each. With `filled` every stage
 * up to the chosen one is filled, for how much of something; without it only the chosen one is. An `icon` stands over its `text`.
 * It also holds a few short words to choose one of, `small`, where all are to be in sight on one line. `label` says to a screen reader what is asked, where no heading does.
 */
export function Scale<Value extends string | number>({
  stages,
  selected,
  tone = "tonal",
  filled = false,
  small = false,
  rising = false,
  label,
  onChoose,
}: {
  label?: string;
  stages: readonly Stage<Value>[];
  selected: Value | null;
  tone?: keyof typeof TONES;
  filled?: boolean;
  /** For words rather than numbers on the stages. */
  small?: boolean;
  /** Each stage is a bar taller than the one before, for how hard or how much; a stage has no text or icon then. */
  rising?: boolean;
  onChoose: (value: Value) => void;
}) {
  const at = stages.findIndex(({ value }) => value === selected);
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="flex-row gap-1">
      {stages.map(({ value, text, icon, accessibilityLabel }, i) => {
        const on = i === at || (filled && i < at);
        const ends = `${i === 0 ? "rounded-l-control" : "rounded-l-md"} ${i === stages.length - 1 ? "rounded-r-control" : "rounded-r-md"}`;
        return (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityLabel={accessibilityLabel}
            accessibilityState={{ checked: i === at }}
            onPress={() => onChoose(value)}
            style={{ minHeight: TOUCH_TARGET }}
            className={`flex-1 active:opacity-80 ${rising ? "justify-end" : `items-center justify-center py-1 ${ends} ${on ? TONES[tone] : "bg-surface-raised"}`}`}
          >
            {rising && (
              <View
                style={{ height: TOUCH_TARGET * (LOWEST + ((1 - LOWEST) * i) / (stages.length - 1)) }}
                className={`rounded-lg ${on ? TONES[tone] : "bg-surface-raised"}`}
              />
            )}
            {icon && <Icon name={icon} color={colors[on ? (tone === "tonal" ? "on-tonal" : "on-chosen") : "text-muted"]} />}
            {text !== undefined && (
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                className={`font-strong ${icon || small ? "text-caption" : "text-body"} ${on ? (tone === "chosen" ? "text-on-chosen" : "text-on-tonal") : "text-text"}`}
              >
                {text}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
