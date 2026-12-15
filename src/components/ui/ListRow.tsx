import type { ReactNode } from "react";
import { Pressable, Text, View, type GestureResponderEvent } from "react-native";
import { colors, TOUCH_TARGET } from "../../theme";
import { Icon, type IconName } from "./Icon";

/**
 * One item of a list; with `onPress` the whole row is the button. `name` completes its accessible name and
 * `accessibilityLabel` replaces it. `role="link"` is for navigation, where a `Link asChild` around the row gives it its press.
 * With `selected` the row is one of several to choose between: a radio button, marked, with no chevron.
 */
export function ListRow({
  title,
  subtitle,
  name,
  accessibilityLabel,
  role = "button",
  testID,
  icon,
  trailing,
  disabled = false,
  selected,
  tone,
  chevron = true,
  onPress,
}: {
  title: string;
  subtitle?: string | undefined;
  name?: string;
  accessibilityLabel?: string;
  role?: "button" | "link";
  testID?: string;
  icon?: IconName;
  trailing?: ReactNode;
  disabled?: boolean;
  selected?: boolean;
  /** `danger` for a row that destroys data: its title in `danger`. */
  tone?: "danger";
  /** Without it a pressable row shows no chevron, for a row that has controls of its own beside it. */
  chevron?: boolean;
  onPress?: ((event: GestureResponderEvent) => void) | undefined;
}) {
  const row = "flex-row items-center gap-3 py-2";
  const choice = selected !== undefined;
  const leading = choice ? (selected ? "radiobox-marked" : "radiobox-blank") : icon;
  const content = (
    <>
      {leading && <Icon name={leading} color={colors[selected ? "text" : "text-muted"]} />}
      <View className="flex-1">
        <Text className={`font-strong text-body ${disabled ? "text-text-muted" : tone === "danger" ? "text-danger" : "text-text"}`}>
          {title}
        </Text>
        {subtitle && <Text className="font-body text-caption text-text-muted">{subtitle}</Text>}
      </View>
      {trailing}
    </>
  );
  if (!onPress && role !== "link") {
    return (
      <View testID={testID} style={{ minHeight: TOUCH_TARGET }} className={row}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole={choice ? "radio" : role}
      // Set, so that the icons' glyphs never become part of the name.
      accessibilityLabel={accessibilityLabel ?? (name ? `${title} ${name}` : title)}
      accessibilityHint={subtitle}
      accessibilityState={choice ? { checked: selected, disabled } : { disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: TOUCH_TARGET }}
      className={`${row} active:opacity-80`}
    >
      {content}
      {!choice && chevron && <Icon name="chevron-right" color={colors["text-muted"]} />}
    </Pressable>
  );
}
