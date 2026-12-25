import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { colors } from "../../theme";
import { Icon, type IconName } from "./Icon";

/**
 * What a list or screen shows when it has nothing, with the action that fixes it when there is one. `quiet` is one muted line, for a part of
 * a screen where nothing is missing or wrong.
 */
export function EmptyState({
  title,
  message,
  icon,
  action,
  quiet = false,
}: {
  title: string;
  message?: string;
  icon?: IconName;
  action?: ReactNode;
  quiet?: boolean;
}) {
  if (quiet) return <Text className="py-2 font-body text-body text-text-muted">{title}</Text>;
  return (
    <View className="items-center gap-2 py-4">
      {icon && (
        <View className="mb-1 h-16 w-16 items-center justify-center rounded-full bg-surface">
          <Icon name={icon} size={30} color={colors["text-muted"]} />
        </View>
      )}
      <Text className="text-center font-display text-heading text-text">{title}</Text>
      {message && <Text className="text-center font-body text-body text-text-muted">{message}</Text>}
      {action && <View className="mt-2 self-stretch">{action}</View>}
    </View>
  );
}
