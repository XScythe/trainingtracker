import { useFont } from "@shopify/react-native-skia";
import { Text, View } from "react-native";
import { CartesianChart, Line, Scatter } from "victory-native";
import { trendWeightSeries, type WeighInInput } from "../domain/trend-weight";
import { formatWeight, type Kg, type WeightUnit } from "../domain/units";
import { colors } from "../theme";
import { formatDayNumber } from "./sessionFormat";

const CHART_HEIGHT = 240;
/** The chart's labels are drawn by Skia, which takes the font file itself rather than a class. */
const LABEL_FONT = require("@expo-google-fonts/geist/400Regular/Geist_400Regular.ttf");
const LABEL_SIZE = 13;
const TREND_RING_RADIUS = 8;

/** The domain's Trend Weight series as the chart's rows, in the user's unit. */
function chartRows(weighIns: readonly WeighInInput[], unit: WeightUnit) {
  const shown = (kg: Kg) => Number(formatWeight(kg, unit));
  return trendWeightSeries(weighIns).map(({ day, weightKg, trendKg }) => ({
    day,
    weighIn: shown(weightKg),
    trend: trendKg === null ? null : shown(trendKg),
  }));
}

/**
 * The Weigh-ins as dots with the Trend Weight as a line through them, or, while they are all of one day and there is nothing to
 * draw a line between, as a ring around that day's dot. `weighIns` are oldest first and at least one.
 */
export function WeightChart({ weighIns, unit }: { weighIns: readonly WeighInInput[]; unit: WeightUnit }) {
  const font = useFont(LABEL_FONT, LABEL_SIZE);
  const rows = chartRows(weighIns, unit);
  const [firstRow] = rows;
  const lastRow = rows.at(-1);
  // Callers pass at least one Weigh-in; with none there is nothing to draw.
  if (!firstRow || !lastRow) return null;
  const first = firstRow.day;
  const last = lastRow.day;
  const oneDay = first === last;
  const weights = rows.map((row) => row.weighIn);
  const axis = { font, labelColor: colors["text-muted"], lineColor: colors.border };
  const count = `${rows.length} ${rows.length === 1 ? "Weigh-in" : "Weigh-ins"}`;
  const span = oneDay ? `on ${formatDayNumber(first)}` : `from ${formatDayNumber(first)} to ${formatDayNumber(last)}`;

  return (
    <View className="gap-2">
      {/* The canvas says nothing to a screen reader, so the box around it describes it. */}
      <View
        testID="weight-chart"
        accessible
        accessibilityLabel={`Body weight chart: ${count} ${span}, with Trend Weight`}
        style={{ height: CHART_HEIGHT }}
      >
        {/* Drawn once with its labels: without them first, it would move as they arrive. */}
        {font && (
          <CartesianChart
            data={rows}
            xKey="day"
            yKeys={["weighIn", "trend"]}
            // Room around the values, and a width for a single day. The Trend Weight is an average, so it stays within them.
            domain={{
              x: oneDay ? [first - 1, last + 1] : [first, last],
              y: [Math.floor(Math.min(...weights)) - 1, Math.ceil(Math.max(...weights)) + 1],
            }}
            domainPadding={{ left: 16, right: 16 }}
            xAxis={{ ...axis, tickValues: oneDay ? [first] : [first, last], formatXLabel: (day) => formatDayNumber(day) }}
            yAxis={[{ ...axis, tickCount: 4 }]}
          >
            {({ points }) => (
              <>
                {oneDay ? (
                  // Wider than the dots, so it shows around them however many the day has. `style` is Skia's paint style.
                  // oxlint-disable-next-line react/style-prop-object
                  <Scatter points={points.trend} radius={TREND_RING_RADIUS} style="stroke" strokeWidth={3} color={colors.info} />
                ) : (
                  <Line points={points.trend} color={colors.info} strokeWidth={3} connectMissingData />
                )}
                <Scatter points={points.weighIn} radius={4} color={colors["text-muted"]} />
              </>
            )}
          </CartesianChart>
        )}
      </View>
      <View accessible={false} importantForAccessibility="no-hide-descendants" className="flex-row flex-wrap items-center gap-x-4 gap-y-1">
        <View className="flex-row items-center gap-2">
          <View className="h-2 w-2 rounded-full bg-text-muted" />
          <Text className="font-body text-caption text-text-muted">Weigh-ins</Text>
        </View>
        <View className="flex-row items-center gap-2">
          <View className={oneDay ? "h-3 w-3 rounded-full border-2 border-info" : "h-1 w-4 rounded-full bg-info"} />
          <Text className="font-body text-caption text-text-muted">Trend Weight</Text>
        </View>
      </View>
    </View>
  );
}
