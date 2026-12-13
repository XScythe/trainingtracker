import { Text, View } from "react-native";

/**
 * A number to read at a glance; `highlight` for a Personal Record or progress. Without a `label` the row or column around it
 * says what it is, on screen and to a screen reader. `align="end"` right-aligns it in a column.
 */
export function NumberDisplay({
  label,
  value,
  unit,
  size = "display",
  highlight = false,
  align = "center",
}: {
  label?: string | undefined;
  value: string;
  unit?: string | undefined;
  size?: "display" | "title";
  highlight?: boolean;
  align?: "center" | "end";
}) {
  return (
    <View
      accessible={label !== undefined}
      accessibilityLabel={label === undefined ? undefined : [label, value, unit].filter(Boolean).join(" ")}
      className={align === "end" ? "items-end" : "items-center"}
    >
      {label !== undefined && <Text className="font-body text-caption text-text-muted">{label}</Text>}
      <View className={`flex-row flex-wrap items-baseline gap-1 ${align === "end" ? "justify-end" : "justify-center"}`}>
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
