import { useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { formatDuration } from "../domain/cardio-log";
import { formatWeeklyChange } from "../domain/trend-weight";
import { WEEKDAYS } from "../domain/training-days";
import { formatWeight } from "../domain/units";
import type { WeeklyReview } from "../domain/weekly-review";
import { useAppData } from "./AppDataProvider";
import { DeloadSuggestion } from "./DeloadSuggestion";
import { ChooseInSettings, InsightAction, Insights } from "./Insights";
import { cardioFigure, sentence } from "./sessionFormat";
import { TargetRange } from "./TargetRange";
import { BarRow } from "./ui/BarRow";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { IconHeader } from "./ui/IconHeader";
import { ListRow } from "./ui/ListRow";
import { NumberDisplay } from "./ui/NumberDisplay";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";
import { useFocusedRead } from "./useFocusedRead";
import { lastWeekText } from "./week-range";

/** To this week's Insights, for someone who came for what was trained since the week reviewed. */
function SeeThisWeek() {
  const router = useRouter();
  return (
    <Button
      icon="chart-bar"
      label="See this week"
      onPress={() => router.dismissTo({ pathname: "/analytics", params: { view: "Overview" } })}
    />
  );
}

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
  subtitle?: string | undefined;
  value: string;
  unit?: string | undefined;
}) {
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${label}: ${unit ? `${value} ${unit}` : value}${subtitle ? `. ${subtitle}` : ""}`}
    >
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
  const moderate = formatDuration(Math.round(cardio.moderateMinutes * 60));
  const rangeText = `${range.min}–${range.max}`;
  const [untrained, setUntrained] = useState(false);
  const notTrained = hardSets.filter(({ sets }) => sets === 0).length;
  // Said where their figures are; only what has no figures of its own here gets a card.
  const hardSetInsights = new Map(insights.filter((i) => i.check === "hard-sets").map((i) => [i.subject, i]));
  const cardioInsight = insights.find((i) => i.check === "cardio");
  const trendInsight = insights.find((i) => i.check === "trend-weight");
  const others = insights.filter((i) => i.check === "reps" || i.check === "rest");
  // A week with Weigh-ins alone has its Trend Weight, and what is judged from it; in place of Hard Sets and cardio it says why.
  return (
    <>
      <DeloadSuggestion suggestion={deload} />
      {(others.length > 0 || (trained && insights.length === 0)) && (
        <Insights title="Insights" insights={others} empty="No Insights for last week." />
      )}
      {trained ? (
        <>
          <Card>
            <IconHeader
              icon="dumbbell"
              title="Hard Sets"
              action={<TargetRange text={rangeText} spoken={`Target ${rangeText} per muscle`} />}
            />
            {(untrained ? hardSets : hardSets.filter(({ sets }) => sets > 0)).map(({ muscle, sets, standing }) => (
              <BarRow
                key={muscle}
                testID="review-hard-sets"
                label={sentence(muscle)}
                detail={standing === null ? UNKNOWN_STANDING : sentence(hardSetInsights.get(muscle)?.action ?? "") || undefined}
                text={String(sets)}
                value={sets}
                range={range}
                accessibilityLabel={
                  hardSetInsights.get(muscle)?.text ??
                  `${muscle}: ${sets}. ${standing === null ? `${UNKNOWN_STANDING} · ${rangeText}` : `${STANDING_TEXT[standing]} ${rangeText}`}`
                }
              />
            ))}
            {!untrained && notTrained > 0 && (
              <Button
                label={`${notTrained} not trained`}
                accessibilityLabel={`Show ${notTrained} ${notTrained === 1 ? "muscle" : "muscles"} not trained`}
                icon="chevron-down"
                onPress={() => setUntrained(true)}
              />
            )}
          </Card>
          <Card>
            <IconHeader
              icon="run"
              title="Cardio"
              action={cardioRange && <TargetRange text={cardioRange} spoken={`Target ${cardioRange} of moderate cardio`} />}
            />
            <Figure testID="review-cardio" label="Total" {...cardioFigure(cardio.minutes)} />
            {targets && (
              <BarRow
                testID="review-cardio-target"
                label="Moderate"
                text={moderate}
                value={cardio.moderateMinutes}
                range={targets.cardioMinutesPerWeek}
                overIsFine
                accessibilityLabel={`Moderate-equivalent ${moderate}, target ${cardioRange}`}
              />
            )}
            {cardioInsight && <InsightAction insight={cardioInsight} />}
          </Card>
        </>
      ) : (
        <View className="gap-2">
          <EmptyState quiet title="No Session logged last week. This week's are reviewed once it is over." />
          <SeeThisWeek />
        </View>
      )}
      {trend && (
        <Card>
          <IconHeader icon="scale-bathroom" title="Body weight" />
          <Figure
            testID="review-trend"
            label="Trend Weight"
            subtitle={
              trend.weeklyChangeKg === null || trend.percent === null
                ? undefined
                : `${formatWeeklyChange(trend.weeklyChangeKg, unit)} · ${trend.percent > 0 ? "+" : ""}${trend.percent}%`
            }
            value={formatWeight(trend.trendKg, unit)}
            unit={unit}
          />
          {trendInsight && <InsightAction insight={trendInsight} />}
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
  return (
    <Screen>
      <SectionHeader title={lastWeekText(review.weekStart)} />
      {review.ready ? (
        <Review review={review} />
      ) : (
        <EmptyState
          icon="calendar-blank"
          title="Nothing logged"
          action={<SeeThisWeek />}
          message={`Each ${WEEKDAYS[(new Date(review.weekStart).getDay() + 6) % 7]} this shows the week before: Hard Sets, cardio, body weight and what to change.`}
        />
      )}
    </Screen>
  );
}
