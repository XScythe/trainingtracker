import { useCallback } from "react";
import { View } from "react-native";
import { formatDuration } from "../domain/cardio-log";
import { formatWeeklyChange } from "../domain/trend-weight";
import { formatWeight } from "../domain/units";
import type { WeeklyReview } from "../domain/weekly-review";
import { useAppData } from "./AppDataProvider";
import { DeloadSuggestion } from "./DeloadSuggestion";
import { ChooseInSettings, Insights } from "./Insights";
import { TargetSources } from "./TargetSources";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { ListRow } from "./ui/ListRow";
import { NumberDisplay } from "./ui/NumberDisplay";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { useFocusedRead } from "./useFocusedRead";
import { weekRange } from "./week-range";

/** A muscle is low while a performed Exercise is missing from the library, which may have trained it: its count is a floor, not a verdict. */
const UNKNOWN_STANDING = "Incomplete: an Exercise is unknown";
const STANDING_TEXT = { under: "Below target", within: "Target", over: "Above target" } as const;

/** A label with its number, and under the label how it stands. One element, so a screen reader reads it as one. */
function Figure({
  testID,
  label,
  subtitle,
  value,
  unit,
}: {
  testID: string;
  label: string;
  subtitle: string;
  value: string;
  unit?: string | undefined;
}) {
  return (
    <View testID={testID} accessible accessibilityLabel={`${label}: ${unit ? `${value} ${unit}` : value}. ${subtitle}`}>
      <ListRow title={label} subtitle={subtitle} trailing={<NumberDisplay value={value} unit={unit} size="title" />} />
    </View>
  );
}

function Review({ review }: { review: WeeklyReview }) {
  const api = useAppData();
  const unit = api.getWeightUnit() ?? "kg";
  const targets = api.getActiveTargets();
  const { trained, hardSets, range, cardio, trend, insights, deload } = review;
  const cardioRange = targets && `${targets.cardioMinutesPerWeek.min}–${targets.cardioMinutesPerWeek.max} min`;
  const [minutes = "", min] = formatDuration(Math.round(cardio.minutes * 60)).split(" ");
  const moderate = formatDuration(Math.round(cardio.moderateMinutes * 60));
  const rangeText = `${range.min}–${range.max}`;
  // A week with Weigh-ins alone has its Trend Weight, and what is judged from it, but no Hard Sets or cardio to show.
  return (
    <>
      <DeloadSuggestion suggestion={deload} />
      {(trained || insights.length > 0) && <Insights title="Insights" insights={insights} empty="No Insights for this week." />}
      {trained && (
        <>
          <Card>
            <SectionHeader title="Hard Sets" />
            {hardSets.map(({ muscle, sets, standing }) => (
              <Figure
                key={muscle}
                testID="review-hard-sets"
                label={muscle}
                subtitle={standing === null ? `${UNKNOWN_STANDING} · ${rangeText}` : `${STANDING_TEXT[standing]} ${rangeText}`}
                value={String(sets)}
              />
            ))}
            {targets && <TargetSources {...targets.hardSetsPerMusclePerWeek} />}
          </Card>
          <Card>
            <SectionHeader title="Cardio" />
            <Figure
              testID="review-cardio"
              label="Total"
              subtitle={`Moderate-equivalent ${moderate} · target ${cardioRange}`}
              value={minutes}
              unit={min}
            />
            {targets && <TargetSources {...targets.cardioMinutesPerWeek} />}
          </Card>
        </>
      )}
      {trend && (
        <Card>
          <SectionHeader title="Body weight" />
          <Figure
            testID="review-trend"
            label="Trend Weight"
            subtitle={
              trend.weeklyChangeKg === null || trend.percent === null
                ? "Under a week of Weigh-ins"
                : `${formatWeeklyChange(trend.weeklyChangeKg, unit)} · ${trend.percent > 0 ? "+" : ""}${trend.percent}%`
            }
            value={formatWeight(trend.trendKg, unit)}
            unit={unit}
          />
        </Card>
      )}
    </>
  );
}

/**
 * The last completed week: a Deload if one is called for, its Insights, Hard Sets per muscle against the Goal Profile's range,
 * cardio and Trend Weight. Opening it is what clears the badge on Home.
 */
export function WeeklyReviewScreen() {
  const api = useAppData();
  // Reading it is opening it: a review that is ready is noted as seen, which is the one that is shown.
  const review = useFocusedRead(useCallback(() => api.openWeeklyReview(), [api]));
  if (review === null)
    return (
      <Screen>
        <ChooseInSettings missing="Choose your Goal Profile and Training Experience in Settings to see the Weekly Review." />
      </Screen>
    );
  const range = weekRange(review.weekStart);
  return (
    <Screen>
      <SectionHeader title={range} />
      {review.ready ? <Review review={review} /> : <EmptyState title={`Nothing logged ${range}`} />}
    </Screen>
  );
}
