// victory-native draws on Skia, which Jest cannot run. Applied to every screen test: what a chart is given reads as text, one line for
// each datum, "label: value", with the x label formatted as the axis would write it.
import { Text } from "react-native";

type Datum = Record<string, number | null>;

export function CartesianChart({
  data,
  xKey,
  yKeys,
  xAxis,
}: {
  data: Datum[];
  xKey: string;
  yKeys: string[];
  xAxis: { formatXLabel: (x: number) => string };
}) {
  return (
    <>
      {data.map((datum, i) => (
        <Text key={i} testID="chart-datum">
          {`${xAxis.formatXLabel(datum[xKey]!)}: ${yKeys.map((key) => datum[key]).join(", ")}`}
        </Text>
      ))}
    </>
  );
}

export const Line = () => null;
export const Scatter = () => null;
