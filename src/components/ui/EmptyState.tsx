import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { colors } from "../../theme";
import { Icon, type IconName } from "./Icon";

/** What a list or screen shows when it has nothing, with the action that fixes it when there is one. */
export function EmptyState({ title, message, icon, action }: { title: string; message?: string; icon?: IconName; action?: ReactNode }) {
  return (
    <View className="items-center gap-2 py-6">
      {icon && <Icon name={icon} size={48} color={colors["text-muted"]} />}
      <Text className="text-center font-display text-heading text-text">{title}</Text>
      {message && <Text className="text-center font-body text-body text-text-muted">{message}</Text>}
      {action && <View className="mt-2 self-stretch">{action}</View>}
    </View>
  );
}
