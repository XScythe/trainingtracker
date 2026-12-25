import { Pressable, Switch, Text, View } from "react-native";
import { BUTTON_HEIGHT, colors } from "../../theme";

/**
 * A setting that is on or off, with its label. The whole row is the switch, so that it is a full touch target;
 * `accessibilityLabel` names it when the label says more.
 */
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
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ checked: value }}
      onPress={() => onValueChange(!value)}
      style={{ minHeight: BUTTON_HEIGHT }}
      className="flex-row items-center justify-between gap-3 active:opacity-80"
    >
      <Text className="flex-1 font-body text-body text-text">{label}</Text>
      {/* Only drawn: touches and screen readers go to the row. */}
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
        <Switch
          accessible={false}
          focusable={false}
          value={value}
          // On is filled like a selected Chip, never accent.
          trackColor={{ false: colors["surface-raised"], true: colors.tonal }}
          thumbColor={colors[value ? "on-tonal" : "text-muted"]}
        />
      </View>
    </Pressable>
  );
}
