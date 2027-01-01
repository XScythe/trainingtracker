import * as Haptics from "expo-haptics";
import { Pressable, Text, type GestureResponderEvent } from "react-native";
import { BUTTON_HEIGHT, colors, LARGE_BUTTON_HEIGHT, PLAYER_BUTTON_HEIGHT } from "../../theme";
import { Icon, type IconName } from "./Icon";

const LOOKS = {
  primary: { box: "bg-accent", label: "text-on-accent", color: colors["on-accent"] },
  secondary: { box: "bg-surface-raised", label: "text-text", color: colors.text },
  danger: { box: "bg-danger-tonal", label: "text-danger", color: colors.danger },
};
const DISABLED = { box: "bg-surface", label: "text-text-muted", color: colors["text-muted"] };
/** How far the system's text size grows a large button's label: further, and the button grows past its 52 dp. */
const LARGE_LABEL_MAX_SCALE = 1.5;
/** The icon of a button that shows nothing else, in dp. */
const BARE_ICON = { player: 40, other: 32 };

/** What each size takes: its height in dp, the size of its icon, and the classes of its box and its label. */
const SIZES = {
  regular: { height: BUTTON_HEIGHT, icon: 20, box: "flex-row gap-2 rounded-control px-5", label: "text-body" },
  compact: { height: BUTTON_HEIGHT, icon: 20, box: "flex-row gap-2 rounded-control px-2", label: "text-body" },
  large: { height: LARGE_BUTTON_HEIGHT, icon: 20, box: "flex-row gap-2 rounded-control px-2", label: "text-row" },
  player: { height: PLAYER_BUTTON_HEIGHT, icon: 32, box: "flex-row gap-2 rounded-full px-4", label: "text-heading" },
  link: { height: BUTTON_HEIGHT, icon: 16, box: "flex-row gap-1 px-3", label: "text-caption" },
  stacked: { height: LARGE_BUTTON_HEIGHT, icon: 22, box: "gap-0.5 rounded-control px-1", label: "text-caption" },
};

type Press = (event: GestureResponderEvent) => void;

/**
 * An action. `primary` is a screen's one accent action and gives a light haptic impact, as `haptic` does on another
 * button that logs sets; `danger` destroys data.
 * `name` completes the accessible name with what it acts on, e.g. "Discard Upper A";
 * `accessibilityLabel` replaces it, e.g. "Finish Session" for "Finish". `size="large"` is a screen's main button and what is pressed
 * mid-set: its label stays on one line, shrinking to fit, so the button is 52 dp at any width and text size. `size="compact"` keeps its label on one
 * line too, at a regular button's height, for a row of short ones. `size="player"` is the round one of the live Session, Done and Start, and
 * `size="stacked"` has its icon over a short label, for a row of three. `size="link"` is the smallest: small words without a ground, for the
 * way few go beside the one most do, still with a full press area. `role="link"` is for
 * navigation, where a `Link asChild` around the button gives it its press. `testID` is for a button whose words a header title
 * shows too, which a flow could not tell apart by text.
 */
export function Button({
  label,
  name,
  accessibilityLabel,
  accessibilityHint,
  variant = "secondary",
  size = "regular",
  icon,
  bare = false,
  haptic = variant === "primary",
  disabled = false,
  role = "button",
  testID,
  onPress,
}: {
  label: string;
  name?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string | undefined;
  variant?: keyof typeof LOOKS;
  size?: keyof typeof SIZES;
  icon?: IconName;
  /** Shows its icon alone, where that says it: ▶ and ✓ in the player, ▶ on Train. The label is still its name. */
  bare?: boolean;
  haptic?: boolean;
  disabled?: boolean;
  testID?: string;
} & ({ role?: "button"; onPress: Press } | { role: "link"; onPress?: Press })) {
  const look = disabled ? DISABLED : LOOKS[variant];
  const { height, icon: iconSize, box, label: labelSize } = SIZES[size];
  const oneLine = size !== "regular";
  return (
    <Pressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? (name ? `${label} ${name}` : label)}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={(event) => {
        // Best effort: a phone without a vibrator still acts.
        if (haptic) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress?.(event);
      }}
      style={{ minHeight: height }}
      className={`items-center justify-center py-1 active:opacity-80 ${box} ${size === "link" ? "" : look.box}`}
    >
      {icon && <Icon name={icon} size={bare ? BARE_ICON[size === "player" ? "player" : "other"] : iconSize} color={look.color} />}
      {!bare && (
        <Text
          numberOfLines={oneLine ? 1 : undefined}
          adjustsFontSizeToFit={oneLine || undefined}
          maxFontSizeMultiplier={oneLine ? LARGE_LABEL_MAX_SCALE : undefined}
          className={`${oneLine ? "shrink" : ""} font-strong ${labelSize} ${look.label}`}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}
