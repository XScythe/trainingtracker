import * as Haptics from "expo-haptics";
import { Pressable, Text, type GestureResponderEvent } from "react-native";
import { BUTTON_HEIGHT, colors, LARGE_TOUCH_TARGET } from "../../theme";
import { Icon, type IconName } from "./Icon";

const LOOKS = {
  primary: { box: "bg-accent", label: "text-on-accent", color: colors["on-accent"] },
  secondary: { box: "bg-surface-raised", label: "text-text", color: colors.text },
  danger: { box: "bg-danger-tonal", label: "text-danger", color: colors.danger },
};
const DISABLED = { box: "bg-surface", label: "text-text-muted", color: colors["text-muted"] };
/** How far the system's text size grows a large button's label: further, and the button grows past its 64 dp. */
const LARGE_LABEL_MAX_SCALE = 1.5;

type Press = (event: GestureResponderEvent) => void;

/**
 * An action. `primary` is a screen's one accent action and gives a light haptic impact, as `haptic` does on another
 * button that logs sets; `danger` destroys data.
 * `name` completes the accessible name with what it acts on, e.g. "Discard Upper A";
 * `accessibilityLabel` replaces it, e.g. "Add 15 seconds" for "+15 s". `size="large"` is for what is pressed mid-set:
 * its label stays on one line, shrinking to fit, so the button is 64 dp at any width and text size. `size="compact"` keeps its label on one
 * line too, at a regular button's height, for a row of short ones. `role="link"` is for
 * navigation, where a `Link asChild` around the button gives it its press. `testID` is for a button whose words a header title
 * shows too, which a flow could not tell apart by text.
 */
export function Button({
  label,
  name,
  accessibilityLabel,
  variant = "secondary",
  size = "regular",
  icon,
  haptic = variant === "primary",
  disabled = false,
  role = "button",
  testID,
  onPress,
}: {
  label: string;
  name?: string;
  accessibilityLabel?: string;
  variant?: keyof typeof LOOKS;
  size?: "regular" | "large" | "compact";
  icon?: IconName;
  haptic?: boolean;
  disabled?: boolean;
  testID?: string;
} & ({ role?: "button"; onPress: Press } | { role: "link"; onPress?: Press })) {
  const look = disabled ? DISABLED : LOOKS[variant];
  const large = size === "large";
  const oneLine = size !== "regular";
  return (
    <Pressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? (name ? `${label} ${name}` : label)}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={(event) => {
        // Best effort: a phone without a vibrator still acts.
        if (haptic) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress?.(event);
      }}
      style={{ minHeight: large ? LARGE_TOUCH_TARGET : BUTTON_HEIGHT }}
      className={`flex-row items-center justify-center gap-2 py-2 active:opacity-80 ${large ? "rounded-card" : "rounded-control"} ${oneLine ? "px-2" : "px-5"} ${look.box}`}
    >
      {icon && <Icon name={icon} size={20} color={look.color} />}
      <Text
        numberOfLines={oneLine ? 1 : undefined}
        adjustsFontSizeToFit={oneLine || undefined}
        maxFontSizeMultiplier={oneLine ? LARGE_LABEL_MAX_SCALE : undefined}
        className={`${oneLine ? "shrink" : ""} ${large ? "font-display text-heading" : "font-strong text-row"} ${look.label}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}
