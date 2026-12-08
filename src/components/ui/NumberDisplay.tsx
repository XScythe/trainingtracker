import { Text, View } from "react-native";

/** A number to read at a glance; `highlight` for a Personal Record or progress. */
export function NumberDisplay({
  label,
  value,
  unit,
  size = "display",
  highlight = false,
}: {
  label: string;
  value: string;
  unit?: string;
  size?: "display" | "title";
  highlight?: boolean;
}) {
  return (
    <View accessible accessibilityLabel={[label, value, unit].filter(Boolean).join(" ")} className="items-center">
      <Text className="font-body text-caption text-text-muted">{label}</Text>
      <View className="flex-row items-baseline gap-1">
        <Text
          style={{ fontVariant: ["tabular-nums"] }}
          className={`font-display ${size === "display" ? "text-display" : "text-title"} ${highlight ? "text-accent" : "text-text"}`}
        >
          {value}
        </Text>
        {unit && <Text className="font-display text-heading text-text-muted">{unit}</Text>}
      </View>
    </View>
  );
}
