import { useFont } from "@shopify/react-native-skia";
import { View } from "react-native";
import { CartesianChart, Line, Scatter } from "victory-native";
import type { EstimatedOneRepMaxPoint } from "../domain/personal-records";
import { formatWeight, type WeightUnit } from "../domain/units";
import { colors } from "../theme";
import { formatDate } from "./sessionFormat";
import { NumberDisplay } from "./ui/NumberDisplay";

const CHART_HEIGHT = 200;
/** The chart's labels are drawn by Skia, which takes the font file itself rather than a class. */
const LABEL_FONT = require("@expo-google-fonts/geist/400Regular/Geist_400Regular.ttf");
const LABEL_SIZE = 13;
const DAY = 86_400_000;

/** With the year where the chart runs over more than one. */
const axisDate = (withYear: boolean) => (time: number) =>
  new Date(time).toLocaleDateString("en-GB", withYear ? { month: "short", year: "numeric" } : { day: "numeric", month: "short" });

/** The Estimated 1RM of each Session over time, in the user's unit. `points` are oldest first and at least one. */
export function OneRepMaxChart({ points, unit }: { points: readonly EstimatedOneRepMaxPoint[]; unit: WeightUnit }) {
  const font = useFont(LABEL_FONT, LABEL_SIZE);
  const rows = points.map((point) => ({ at: point.startedAt, estimate: Number(formatWeight(point.kg, unit)) }));
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (!first || !last) return null;
  const years = new Date(first.at).getFullYear() !== new Date(last.at).getFullYear();
  const estimates = rows.map((row) => row.estimate);
  const axis = { font, labelColor: colors["text-muted"], lineColor: colors.border };
  const count = `${rows.length} ${rows.length === 1 ? "Session" : "Sessions"}`;
  const span =
    rows.length === 1
      ? `on ${formatDate(first.at)}`
      : `from ${formatDate(first.at)} to ${formatDate(last.at)}, first ${first.estimate} ${unit}`;

  return (
    <View className="gap-2">
      <NumberDisplay size="title" value={String(last.estimate)} unit={unit} />
      {/* The canvas says nothing to a screen reader, so the box around it describes it. */}
      <View
        testID="one-rep-max-chart"
        accessible
        accessibilityLabel={`Estimated 1RM chart: ${count} ${span}, latest ${last.estimate} ${unit}`}
        style={{ height: CHART_HEIGHT }}
      >
        {/* Drawn once with its labels: without them first, it would move as they arrive. */}
        {font && (
          <CartesianChart
            data={rows}
            xKey="at"
            yKeys={["estimate"]}
            // Room around the values, and a width for a single Session.
            domain={{
              x: first.at === last.at ? [first.at - DAY, first.at + DAY] : [first.at, last.at],
              y: [Math.max(0, Math.floor(Math.min(...estimates)) - 1), Math.ceil(Math.max(...estimates)) + 1],
            }}
            domainPadding={{ left: 16, right: 16 }}
            xAxis={{ ...axis, tickValues: first.at === last.at ? [first.at] : [first.at, last.at], formatXLabel: axisDate(years) }}
            yAxis={[{ ...axis, tickCount: 4 }]}
          >
            {({ points: drawn }) => (
              <>
                <Line points={drawn.estimate} color={colors.info} strokeWidth={3} />
                <Scatter points={drawn.estimate} radius={4} color={colors.info} />
              </>
            )}
          </CartesianChart>
        )}
      </View>
    </View>
  );
}
