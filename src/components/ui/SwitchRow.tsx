import { Switch, Text, View } from "react-native";
import { colors, TOUCH_TARGET } from "../../theme";

/** A setting that is on or off, with its label; `accessibilityLabel` names the switch when the label says more. */
export function SwitchRow({
  label,
  accessibilityLabel,
  value,
  onValueChange,
}: {
  label: string;
  accessibilityLabel?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}) {
  return (
    <View style={{ minHeight: TOUCH_TARGET }} className="flex-row items-center justify-between gap-3">
      <Text className="flex-1 font-body text-body text-text">{label}</Text>
      <Switch
        accessibilityRole="switch"
        accessibilityLabel={accessibilityLabel ?? label}
        value={value}
        onValueChange={onValueChange}
        // On is filled like a selected Chip, never accent.
        trackColor={{ false: colors.border, true: colors["text-muted"] }}
        thumbColor={colors.text}
      />
    </View>
  );
}
