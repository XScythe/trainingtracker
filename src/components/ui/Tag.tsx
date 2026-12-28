import { Text, View } from "react-native";
import { colors } from "../../theme";
import { Icon, type IconName } from "./Icon";

const TONES = {
  plain: { box: "bg-surface-raised", label: "text-text", icon: colors["text-muted"] },
  tonal: { box: "bg-tonal", label: "text-on-tonal", icon: colors["on-tonal"] },
  warning: { box: "bg-surface-raised", label: "text-warning", icon: colors.warning },
};

/**
 * A fact about a thing in a word or two, to be read and never pressed: a pill that is pressed is a `Chip`.
 * `tonal` for the ones that matter most. `accessibilityLabel` adds what kind of fact it is, e.g. "Equipment barbell". An `icon`, only
 * where everybody knows it for the word beside it.
 */
export function Tag({
  icon,
  label,
  accessibilityLabel,
  tone = "plain",
}: {
  icon?: IconName;
  label: string;
  accessibilityLabel: string;
  tone?: keyof typeof TONES;
}) {
  const look = TONES[tone];
  return (
    <View accessible accessibilityLabel={accessibilityLabel} className={`flex-row items-center gap-1 rounded-lg px-2 py-1 ${look.box}`}>
      {icon && <Icon name={icon} size={16} color={look.icon} />}
      <Text className={`shrink font-strong text-caption ${look.label}`}>{label}</Text>
    </View>
  );
}
