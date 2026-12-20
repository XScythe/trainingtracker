import { useRouter } from "expo-router";
import { Text, View } from "react-native";
import type { AppDataApi } from "../data/api";
import type { CheckedExercise, Insight } from "../domain/best-practice-checks";
import { TargetSources } from "./TargetSources";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { SectionHeader } from "./ui/SectionHeader";

/** The Exercises as the Best-Practice Checks read them, Excluded ones too: excluding one does not undo what was done with it. */
export function checkedExercises(api: AppDataApi): (exerciseId: string) => CheckedExercise | null {
  const exercises = new Map([...api.listExercises(), ...api.listExercises({ excluded: true })].map((e) => [e.id, e]));
  return (id) => exercises.get(id) ?? null;
}

function InsightText({ children, testID }: { children: string; testID: string }) {
  return (
    <Text testID={testID} className="font-body text-body text-text">
      {children}
    </Text>
  );
}

/** One line per Insight; those of one check share their range, so its source is named once under them. */
function InsightLines({ insights }: { insights: readonly Insight[] }) {
  const checks = [...new Set(insights.map((i) => i.check))];
  return checks.map((check) => {
    const ofCheck = insights.filter((i) => i.check === check);
    const [first] = ofCheck;
    return (
      <View key={check} className="gap-1">
        {ofCheck.map((insight) => (
          <InsightText key={insight.text} testID="insight">
            {insight.text}
          </InsightText>
        ))}
        {first && <TargetSources citations={first.citations} note={first.note} />}
      </View>
    );
  });
}

/** What shows while the settings the Insights are judged by are not chosen: what is missing, and the way to choose it. */
export function ChooseInSettings({ missing, shape }: { missing: string; shape?: "pill" | "card" }) {
  const router = useRouter();
  return <EmptyState title={missing} action={<Button shape={shape} label="Open Settings" onPress={() => router.push("/settings")} />} />;
}

/**
 * The Insights under their heading. `insights` is null while no Goal Profile and Training Experience are chosen;
 * `empty` is what to say when there are none.
 */
export function Insights({ title, insights, empty }: { title: string; insights: readonly Insight[] | null; empty: string }) {
  return (
    <View className="gap-2">
      <SectionHeader title={title} />
      {insights === null ? (
        <ChooseInSettings missing="Choose your Goal Profile and Training Experience in Settings to see Insights." />
      ) : insights.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <InsightLines insights={insights} />
      )}
    </View>
  );
}
