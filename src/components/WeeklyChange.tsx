import { Text, View } from "react-native";
import { trendWeightRate, type ActiveTargets } from "../domain/goal-profile-targets";
import { formatWeeklyChange, isRecentWeighIn, weeklyTrendChangeKg, type TrendWeightPoint } from "../domain/trend-weight";
import type { WeightUnit } from "../domain/units";
import { colors } from "../theme";
import { TargetRange } from "./TargetRange";
import { Icon } from "./ui/Icon";

const signedPercent = (percent: number) => `${percent > 0 ? "+" : ""}${percent}%`;

/** The Goal Profile's range for the weekly change of Trend Weight. */
function RateTarget({ targets }: { targets: ActiveTargets }) {
  const { min, max, exclusive } = targets.trendWeightChangePercentPerWeek;
  const range = exclusive ? `between ${signedPercent(min)} and ${signedPercent(max)}` : `${signedPercent(min)} to ${signedPercent(max)}`;
  return <TargetRange text={`${range} a week`} spoken={`${targets.goalProfile} target: ${range} per week`} />;
}

/** The day a week after `time`, e.g. "Fri 1 Jan". */
const dayAfterWeek = (time: number) => {
  const day = new Date(time);
  day.setDate(day.getDate() + 7);
  return day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
};

/** The least the scale reaches to each side of no change, in percent of body weight a week. */
const LEAST_REACH = 1;

/** Where a weekly change stands on a scale from loss to gain: the target as a band, no change as a line, and the change as a mark. */
function RateScale({ percent, targets }: { percent: number; targets: ActiveTargets }) {
  const { min, max } = targets.trendWeightChangePercentPerWeek;
  const reach = Math.max(LEAST_REACH, Math.abs(min), Math.abs(max), Math.abs(percent)) * 1.1;
  const at = (value: number) => ((value + reach) / (2 * reach)) * 100;
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" className="h-5 justify-center">
      <View className="h-2 overflow-hidden rounded-full bg-surface-raised">
        <View style={{ left: `${at(min)}%`, width: `${at(max) - at(min)}%` }} className="absolute inset-y-0 bg-accent/40" />
      </View>
      <View className="absolute inset-y-0 left-1/2 w-px bg-text-subtle" />
      <View style={{ left: `${at(percent)}%`, marginLeft: -8 }} className="absolute h-4 w-4 rounded-full bg-text" />
    </View>
  );
}

/** How much the Trend Weight changes a week and, with a Goal Profile, how that stands against its target range. */
export function WeeklyChange({
  trend,
  targets,
  unit,
  now,
}: {
  trend: readonly TrendWeightPoint[];
  targets: ActiveTargets | null;
  unit: WeightUnit;
  /** Epoch milliseconds, for whether the last Weigh-in is recent enough to say anything of this week. */
  now: number;
}) {
  const latest = trend.at(-1);
  const stale = latest !== undefined && !isRecentWeighIn(latest, now);
  const weeklyChange = stale ? null : weeklyTrendChangeKg(trend);
  const from = trend[0] && dayAfterWeek(trend[0].recordedAt);
  const rate =
    latest && targets && weeklyChange !== null
      ? trendWeightRate(weeklyChange, latest.trendKg, targets.trendWeightChangePercentPerWeek)
      : null;
  return (
    <View className="gap-2">
      {weeklyChange === null ? (
        <View
          testID="weekly-change"
          accessible
          accessibilityLabel={
            stale ? "Shown again after your next Weigh-in." : `Shown once your Weigh-ins span 7 days${from ? `, from ${from}` : ""}.`
          }
          className="flex-row items-center gap-2"
        >
          <Icon name="calendar-clock" color={colors["text-muted"]} />
          <Text className="flex-1 font-body text-body text-text-muted">
            {stale ? "After your next Weigh-in" : from ? `With a Weigh-in from ${from}` : "After 7 days"}
          </Text>
        </View>
      ) : (
        <View className="flex-row items-center gap-2">
          <Icon name={weeklyChange > 0 ? "trending-up" : weeklyChange < 0 ? "trending-down" : "trending-neutral"} color={colors.info} />
          <Text testID="weekly-change" className="flex-1 font-display text-heading text-text">
            {formatWeeklyChange(weeklyChange, unit)}
          </Text>
        </View>
      )}
      {rate && targets && (
        <>
          <RateScale percent={rate.percent} targets={targets} />
          <Text testID="weekly-rate" className="font-body text-body text-text">
            {`${signedPercent(rate.percent)} of body weight per week: ${rate.standing} the target range`}
          </Text>
        </>
      )}
      {targets && <RateTarget targets={targets} />}
    </View>
  );
}
