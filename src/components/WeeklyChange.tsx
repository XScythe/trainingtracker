import { Text, View } from "react-native";
import { trendWeightRate, type ActiveTargets } from "../domain/goal-profile-targets";
import { formatWeeklyChange, weeklyTrendChangeKg, type TrendWeightPoint } from "../domain/trend-weight";
import type { WeightUnit } from "../domain/units";
import { TargetSources } from "./TargetSources";

const signedPercent = (percent: number) => `${percent > 0 ? "+" : ""}${percent}%`;

/** The Goal Profile's range for the weekly change of Trend Weight, with its sources. */
export function RateTarget({ targets }: { targets: ActiveTargets }) {
  const { min, max, exclusive, citations, note } = targets.trendWeightChangePercentPerWeek;
  const range = exclusive ? `between ${signedPercent(min)} and ${signedPercent(max)}` : `${signedPercent(min)} to ${signedPercent(max)}`;
  return (
    <View className="gap-1">
      <Text className="font-body text-body text-text">{`${targets.goalProfile} target: ${range} per week`}</Text>
      <TargetSources citations={citations} note={note} />
    </View>
  );
}

/** How much the Trend Weight changes a week and, with a Goal Profile, how that stands against its target range. */
export function WeeklyChange({
  trend,
  targets,
  unit,
}: {
  trend: readonly TrendWeightPoint[];
  targets: ActiveTargets | null;
  unit: WeightUnit;
}) {
  const latest = trend.at(-1);
  const weeklyChange = weeklyTrendChangeKg(trend);
  const rate =
    latest && targets && weeklyChange !== null
      ? trendWeightRate(weeklyChange, latest.trendKg, targets.trendWeightChangePercentPerWeek)
      : null;
  return (
    <>
      <Text testID="weekly-change" className="font-body text-body text-text">
        {weeklyChange === null ? "Shown once your Weigh-ins span 7 days." : formatWeeklyChange(weeklyChange, unit)}
      </Text>
      {rate && (
        <Text testID="weekly-rate" className="font-body text-body text-text">
          {`${signedPercent(rate.percent)} of body weight per week: ${rate.standing} the target range`}
        </Text>
      )}
      {targets && <RateTarget targets={targets} />}
    </>
  );
}
