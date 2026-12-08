import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { colors, TOUCH_TARGET } from "../../theme";
import { Icon, type IconName } from "./Icon";

/** One item of a list; with `onPress` the whole row is the button. `name` completes its accessible name. */
export function ListRow({
  title,
  subtitle,
  name,
  icon,
  trailing,
  disabled = false,
  onPress,
}: {
  title: string;
  subtitle?: string;
  name?: string;
  icon?: IconName;
  trailing?: ReactNode;
  disabled?: boolean;
  onPress?: (() => void) | undefined;
}) {
  const row = "flex-row items-center gap-3 py-2";
  const content = (
    <>
      {icon && <Icon name={icon} color={colors["text-muted"]} />}
      <View className="flex-1">
        <Text className={`font-strong text-body ${disabled ? "text-text-muted" : "text-text"}`}>{title}</Text>
        {subtitle && <Text className="font-body text-caption text-text-muted">{subtitle}</Text>}
      </View>
      {trailing}
    </>
  );
  if (!onPress) {
    return (
      <View style={{ minHeight: TOUCH_TARGET }} className={row}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      // Set, so that the icons' glyphs never become part of the name.
      accessibilityLabel={name ? `${title} ${name}` : title}
      accessibilityHint={subtitle}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: TOUCH_TARGET }}
      className={`${row} active:opacity-80`}
    >
      {content}
      <Icon name="chevron-right" color={colors["text-muted"]} />
    </Pressable>
  );
}
