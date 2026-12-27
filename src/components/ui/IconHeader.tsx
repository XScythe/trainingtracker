import type { ReactNode } from "react";
import { View } from "react-native";
import { colors } from "../../theme";
import { Icon, type IconName } from "./Icon";
import { SectionHeader } from "./SectionHeader";

/** A card's heading behind the icon of what it is about, to be found by its shape among other cards; `action` stands beside it, such as its target. */
export function IconHeader({ icon, title, action }: { icon: IconName; title: string; action?: ReactNode }) {
  return (
    <View className="flex-row items-center gap-3">
      <View className="h-9 w-9 items-center justify-center rounded-cell bg-surface-raised">
        <Icon name={icon} size={20} color={colors["text-muted"]} />
      </View>
      <View className="flex-1">
        <SectionHeader title={title} action={action} />
      </View>
    </View>
  );
}
