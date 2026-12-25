import { View } from "react-native";
import { colors } from "../../theme";
import { Icon, type IconName } from "./Icon";
import { SectionHeader } from "./SectionHeader";

/** A card's heading behind the icon of what it is about, to be found by its shape among other cards. */
export function IconHeader({ icon, title }: { icon: IconName; title: string }) {
  return (
    <View className="flex-row items-center gap-3">
      <View className="h-9 w-9 items-center justify-center rounded-cell bg-surface-raised">
        <Icon name={icon} size={20} color={colors["text-muted"]} />
      </View>
      <View className="flex-1">
        <SectionHeader title={title} />
      </View>
    </View>
  );
}
