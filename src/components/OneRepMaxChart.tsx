import { useFont } from "@shopify/react-native-skia";
import { Text, View } from "react-native";
import { CartesianChart, Line, Scatter } from "victory-native";
import type { EstimatedOneRepMaxPoint } from "../domain/personal-records";
import { formatWeight, type WeightUnit } from "../domain/units";
import { colors } from "../theme";
import { formatSessionDate } from "./sessionFormat";

const CHART_HEIGHT = 200;
/** The chart's labels are drawn by Skia, which takes the font file itself rather than a class. */
const LABEL_FONT = require("@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf");
const LABEL_SIZE = 13;
const DAY = 86_400_000;

const axisDate = (time: number) => new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** The Estimated 1RM of each Session over time, in the user's unit. `points` are oldest first and at least one. */
export function OneRepMaxChart({ points, unit }: { points: readonly EstimatedOneRepMaxPoint[]; unit: WeightUnit }) {
  const font = useFont(LABEL_FONT, LABEL_SIZE);
  const rows = points.map((point) => ({ at: point.startedAt, estimate: Number(formatWeight(point.kg, unit)) }));
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (!first || !last) return null;
  const estimates = rows.map((row) => row.estimate);
  const axis = { font, labelColor: colors["text-muted"], lineColor: colors.border };
  const count = `${rows.length} ${rows.length === 1 ? "Session" : "Sessions"}`;
  const span =
    rows.length === 1
      ? `on ${formatSessionDate(first.at)}`
      : `from ${formatSessionDate(first.at)} to ${formatSessionDate(last.at)}, first ${first.estimate} ${unit}`;

  const measure = `one Session's highest Estimated 1RM (${unit}) from its Hard Sets of 12 reps or fewer`;
  // One Session draws a dot and no line.
  const caption =
    rows.length === 1 ? `The dot is ${measure}.` : `Each dot is ${measure}. The line joins them from the oldest Session to the latest.`;

  return (
    <View className="gap-2">
      {/* The canvas says nothing to a screen reader, so the box around it describes it. */}
      <View
        testID="one-rep-max-chart"
        accessible
        accessibilityLabel={`Estimated 1RM chart: ${count} ${span}, latest ${last.estimate} ${unit}`}
        style={{ height: CHART_HEIGHT }}
      >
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
          xAxis={{ ...axis, tickValues: first.at === last.at ? [first.at] : [first.at, last.at], formatXLabel: axisDate }}
          yAxis={[{ ...axis, tickCount: 4 }]}
        >
          {({ points: drawn }) => (
            <>
              <Line points={drawn.estimate} color={colors.info} strokeWidth={3} />
              <Scatter points={drawn.estimate} radius={4} color={colors.info} />
            </>
          )}
        </CartesianChart>
      </View>
      <Text className="font-body text-caption text-text-muted">{caption}</Text>
    </View>
  );
}
