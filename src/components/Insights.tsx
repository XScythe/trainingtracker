import { useRouter } from "expo-router";
import { Text, View } from "react-native";
import type { AppDataApi } from "../data/api";
import type { BestPracticeCheck, CheckedExercise, Insight } from "../domain/best-practice-checks";
import { sentence } from "./sessionFormat";
import { TargetRange } from "./TargetRange";
import { BarRow } from "./ui/BarRow";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { Icon, type IconName } from "./ui/Icon";
import { IconHeader } from "./ui/IconHeader";
import { SectionHeader } from "./ui/SectionHeader";
import { colors } from "../theme";

/** The Exercises as the Best-Practice Checks read them, Excluded ones too: excluding one does not undo what was done with it. */
export function checkedExercises(api: AppDataApi): (exerciseId: string) => CheckedExercise | null {
  const exercises = new Map([...api.listExercises(), ...api.listExercises({ excluded: true })].map((e) => [e.id, e]));
  return (id) => exercises.get(id) ?? null;
}

const CHECKS: Record<BestPracticeCheck, { icon: IconName; title: string }> = {
  "hard-sets": { icon: "dumbbell", title: "Hard Sets" },
  reps: { icon: "counter", title: "Reps" },
  rest: { icon: "timer-outline", title: "Rest" },
  cardio: { icon: "heart-pulse", title: "Cardio" },
  "trend-weight": { icon: "scale-bathroom", title: "Body weight" },
};

/** An amount outside its range, on a bar with the range on it; what to change stands under its name. */
function AmountInsight({ insight, amount }: { insight: Insight; amount: NonNullable<Insight["amount"]> }) {
  return (
    <BarRow
      testID="insight"
      label={sentence(insight.subject)}
      detail={sentence(insight.action)}
      text={String(amount.value)}
      value={amount.value}
      range={amount}
      overIsFine={insight.check === "cardio"}
      accessibilityLabel={insight.text}
    />
  );
}

/** What to change, with what was found under it. */
function AdviceInsight({ insight }: { insight: Insight }) {
  return (
    <View testID="insight" accessible accessibilityLabel={insight.text} className="flex-row gap-3">
      <Icon name={insight.standing === "under" ? "arrow-up" : "arrow-down"} size={20} color={colors["text-muted"]} />
      <View className="flex-1">
        <Text className="font-strong text-body text-text">{insight.subject}</Text>
        <Text className="font-body text-body text-text">{sentence(insight.action)}</Text>
        <Text className="font-body text-caption text-text-muted">{sentence(insight.found)}</Text>
      </View>
    </View>
  );
}

/** What to change alone, under the figures it was found in. */
export function InsightAction({ insight }: { insight: Insight }) {
  return (
    <View testID="insight" accessible accessibilityLabel={insight.text} className="flex-row items-center gap-3">
      <Icon
        name={insight.standing === "under" ? "arrow-up" : insight.check === "cardio" ? "check" : "arrow-down"}
        size={20}
        color={colors["text-muted"]}
      />
      <Text className="flex-1 font-strong text-body text-text">{sentence(insight.action)}</Text>
    </View>
  );
}

/** A card for each check that found something, the ones it found under it. */
function InsightCards({ insights }: { insights: readonly Insight[] }) {
  return [...new Set(insights.map((i) => i.check))].map((check) => {
    const ofCheck = insights.filter((i) => i.check === check);
    const amount = ofCheck[0]?.amount;
    return (
      <Card key={check}>
        <IconHeader
          {...CHECKS[check]}
          action={
            amount && (
              <TargetRange
                text={`${amount.min}–${amount.max}${check === "cardio" ? " min" : ""}`}
                spoken={`Target ${amount.min}–${amount.max} ${check === "cardio" ? "moderate min" : "sets per muscle"} a week`}
              />
            )
          }
        />
        {ofCheck.map((insight) =>
          insight.amount ? (
            <AmountInsight key={insight.text} insight={insight} amount={insight.amount} />
          ) : (
            <AdviceInsight key={insight.text} insight={insight} />
          ),
        )}
      </Card>
    );
  });
}

/** What shows while the settings the Insights are judged by are not chosen: what is missing, and the way to choose it. */
export function ChooseInSettings({ missing }: { missing: string }) {
  const router = useRouter();
  return <EmptyState title={missing} action={<Button label="Open Settings" onPress={() => router.push("/settings")} />} />;
}

/**
 * The Insights under their heading. `insights` is null while no Goal Profile and Training Experience are chosen;
 * `empty` is what to say when there are none.
 */
export function Insights({ title, insights, empty }: { title: string; insights: readonly Insight[] | null; empty: string }) {
  return (
    <View className="gap-3">
      <SectionHeader title={title} />
      {insights === null ? (
        <ChooseInSettings missing="Choose your Goal Profile and Training Experience in Settings to see Insights." />
      ) : insights.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <InsightCards insights={insights} />
      )}
    </View>
  );
}
