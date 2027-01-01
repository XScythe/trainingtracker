import type { ReactNode } from "react";
import { Pressable } from "react-native";
import { TOUCH_TARGET } from "../../theme";

/**
 * A composed thing that is pressed as one: an Exercise's photo with its name, the set that comes next. At least a touch target high;
 * without `onPress` it is only read. `className` lays out and fills it, `accessibilityLabel` says all it shows.
 */
export function PressArea({
  accessibilityLabel,
  accessibilityHint,
  expanded,
  selected,
  testID,
  className = "",
  wraps = false,
  onPress,
  children,
}: {
  accessibilityLabel: string;
  accessibilityHint?: string;
  /** For one that shows and hides something under it. */
  expanded?: boolean;
  /** For one of several of which one is shown. */
  selected?: boolean;
  testID?: string | undefined;
  className?: string;
  /**
   * For one around other controls, which a screen reader then reaches one by one: it passes this by, so something inside must be
   * pressed for the same. Its label is not read.
   */
  wraps?: boolean;
  onPress?: (() => void) | undefined;
  children: ReactNode;
}) {
  return (
    <Pressable
      testID={testID}
      accessible={!wraps}
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={expanded === undefined && selected === undefined ? undefined : { expanded, selected }}
      disabled={!onPress}
      onPress={onPress}
      style={{ minHeight: TOUCH_TARGET }}
      className={`${className} active:opacity-80`}
    >
      {children}
    </Pressable>
  );
}
