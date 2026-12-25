import { View } from "react-native";

/** The height of the largest column, in dp. */
const HEIGHT = 96;
/** What a column of nothing still shows of itself, in dp, so that its place is seen. */
const NOTHING = 2;

export interface Column {
  key: string;
  value: number;
  /** Its whole meaning, for a screen reader: when, and how much. */
  accessibilityLabel: string;
}

/**
 * Amounts over time as columns side by side, oldest first, for their shape at a glance: the figure of the one `selected` stands beside them
 * in text. `range` is drawn as a band behind them, where the amount should be, and the selected column turns `warning` past it.
 */
export function Columns({
  columns,
  selected,
  range,
  testID,
}: {
  columns: readonly Column[];
  selected: string;
  range?: { min: number; max: number } | undefined;
  testID?: string;
}) {
  const most = Math.max(range?.max ?? 0, ...columns.map((c) => c.value), Number.MIN_VALUE);
  const high = (value: number) => Math.max(NOTHING, (value / most) * HEIGHT);
  return (
    <View style={{ height: HEIGHT }} className="flex-row items-end gap-1">
      {range && (
        <View
          pointerEvents="none"
          style={{ bottom: high(range.min), height: high(range.max) - high(range.min) }}
          className="absolute inset-x-0 rounded-sm bg-surface-raised"
        />
      )}
      {columns.map(({ key, value, accessibilityLabel }) => {
        const chosen = key === selected;
        return (
          <View
            key={key}
            testID={testID}
            accessible
            accessibilityLabel={accessibilityLabel}
            style={{ height: HEIGHT }}
            className="flex-1 justify-end"
          >
            <View
              style={{ height: high(value) }}
              className={`rounded-sm ${value === 0 ? "bg-border" : !chosen ? "bg-accent/40" : range && value > range.max ? "bg-warning" : "bg-accent"}`}
            />
          </View>
        );
      })}
    </View>
  );
}
