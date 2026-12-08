import { useFont } from "@shopify/react-native-skia";
import { Text, View } from "react-native";
import { CartesianChart, Line, Scatter } from "victory-native";
import { dayNumber, trendWeight, type WeighInInput } from "../domain/trend-weight";
import { formatWeight, type WeightUnit } from "../domain/units";
import { colors } from "../theme";
import { formatDayNumber } from "./sessionFormat";

const CHART_HEIGHT = 240;
/** The chart's labels are drawn by Skia, which takes the font file itself rather than a class. */
const LABEL_FONT = require("@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf");
const LABEL_SIZE = 13;

/** One row for each Weigh-in, oldest first, with the day's Trend Weight on its latest one, in the user's unit. */
function chartRows(weighIns: readonly WeighInInput[], unit: WeightUnit) {
  const shown = (kg: number) => Number(formatWeight(kg, unit));
  const trend = new Map(trendWeight(weighIns).map((point) => [dayNumber(point.recordedAt), point.trendKg]));
  return weighIns.map((weighIn, i) => {
    const day = dayNumber(weighIn.recordedAt);
    const next = weighIns[i + 1];
    const latestOfDay = !next || dayNumber(next.recordedAt) !== day;
    return { day, weighIn: shown(weighIn.weightKg), trend: latestOfDay ? shown(trend.get(day)!) : null };
  });
}

/** The Weigh-ins as dots with the Trend Weight as a line through them. `weighIns` are oldest first and at least one. */
export function WeightChart({ weighIns, unit }: { weighIns: readonly WeighInInput[]; unit: WeightUnit }) {
  const font = useFont(LABEL_FONT, LABEL_SIZE);
  const rows = chartRows(weighIns, unit);
  const first = rows[0].day;
  const last = rows[rows.length - 1].day;
  const weights = rows.map((row) => row.weighIn);
  const axis = { font, labelColor: colors["text-muted"], lineColor: colors.border };
  const count = `${rows.length} ${rows.length === 1 ? "Weigh-in" : "Weigh-ins"}`;
  const span = first === last ? `on ${formatDayNumber(first)}` : `from ${formatDayNumber(first)} to ${formatDayNumber(last)}`;

  return (
    <View className="gap-2">
      {/* The canvas says nothing to a screen reader, so the box around it describes it. */}
      <View
        testID="weight-chart"
        accessible
        accessibilityLabel={`Body weight chart: ${count} ${span}, with Trend Weight`}
        style={{ height: CHART_HEIGHT }}
      >
        <CartesianChart
          data={rows}
          xKey="day"
          yKeys={["weighIn", "trend"]}
          // Room around the values, and a width for a single day. The Trend Weight is an average, so it stays within them.
          domain={{
            x: first === last ? [first - 1, last + 1] : [first, last],
            y: [Math.floor(Math.min(...weights)) - 1, Math.ceil(Math.max(...weights)) + 1],
          }}
          domainPadding={{ left: 16, right: 16 }}
          xAxis={{ ...axis, tickValues: first === last ? [first] : [first, last], formatXLabel: (day) => formatDayNumber(day) }}
          yAxis={[{ ...axis, tickCount: 4 }]}
        >
          {({ points }) => (
            <>
              <Line points={points.trend} color={colors.info} strokeWidth={3} connectMissingData />
              <Scatter points={points.weighIn} radius={4} color={colors["text-muted"]} />
            </>
          )}
        </CartesianChart>
      </View>
      <Text className="font-body text-caption text-text-muted">Dots: Weigh-ins ({unit}). Line: Trend Weight.</Text>
    </View>
  );
}
