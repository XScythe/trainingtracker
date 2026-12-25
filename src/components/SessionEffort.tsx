import { useState } from "react";
import { Text, View } from "react-native";
import type { Session } from "../data/sessions";
import { SESSION_EFFORTS, type PlanAdvice, type SessionEffort as Effort, type SetsChange } from "../domain/plan-advice";
import { useAppData } from "./AppDataProvider";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Scale } from "./ui/Scale";
import { SectionHeader } from "./ui/SectionHeader";

/** The bar's colour at each stage: calm, then a warning, then the end of it. */
const TONES = ["info", "info", "warning", "warning", "danger"] as const;

const setsText = (sets: number) => `${sets} ${sets === 1 ? "set" : "sets"}`;

/** What the answers so far make of the plan, in words. */
function adviceText(advice: PlanAdvice): string {
  switch (advice.kind) {
    case "wait":
      return `Answer after ${advice.sessions === 1 ? "one more Session" : `${advice.sessions} more Sessions`} of this Workout Template to get advice on its sets.`;
    case "keep":
      return "Your sets fit. Keep the plan as it is.";
    case "lighter":
      return "Two very hard Sessions in a row. Use a little less weight next time.";
    case "add-set":
      return `You have room for more. ${advice.muscle}: ${setsText(advice.weeklySets)} planned a week, which is below your target. Do ${advice.to} sets of ${advice.exerciseName} instead of ${advice.from}.`;
    case "remove-set":
      return `Two very hard Sessions in a row. Do ${advice.to} sets of ${advice.exerciseName} instead of ${advice.from}. ${advice.muscle} stays within your target.`;
  }
}

/** Asks how hard the Session was, and says what the answers make of its Workout Template's sets; nothing changes until it is accepted. */
export function SessionEffort({ session, onAnswer }: { session: Session; onAnswer: () => void }) {
  const api = useAppData();
  const [accepted, setAccepted] = useState<SetsChange | null>(null);
  const advice = session.effort === null ? null : api.getPlanAdvice(session.id);
  const answer = (effort: Effort) => {
    api.setSessionEffort(session.id, session.effort === effort ? null : effort);
    onAnswer();
  };
  const at = SESSION_EFFORTS.findIndex(({ effort }) => effort === session.effort);
  const chosen = SESSION_EFFORTS[at];
  const isChange = advice?.kind === "add-set" || advice?.kind === "remove-set";
  return (
    <Card testID="session-effort">
      <SectionHeader title="How hard was it?" />
      <View className="gap-1">
        <Scale
          filled
          tone={at < 0 ? "info" : (TONES[at] ?? "info")}
          stages={SESSION_EFFORTS.map(({ effort, label }) => ({ value: effort, accessibilityLabel: `${label} Session` }))}
          selected={session.effort}
          onChoose={answer}
        />
        <View accessible={false} importantForAccessibility="no-hide-descendants" className="flex-row items-baseline justify-between">
          <Text className="font-body text-caption text-text-muted">{SESSION_EFFORTS[0].label}</Text>
          <Text className="font-strong text-body text-text">{chosen?.label ?? " "}</Text>
          <Text className="font-body text-caption text-text-muted">{SESSION_EFFORTS.at(-1)!.label}</Text>
        </View>
      </View>
      {accepted ? (
        <Text testID="plan-advice" accessibilityLiveRegion="polite" className="font-body text-body text-text">
          {`${accepted.exerciseName}: ${setsText(accepted.to)} from next time.`}
        </Text>
      ) : (
        advice && (
          <View className="gap-2">
            <Text testID="plan-advice" accessibilityLiveRegion="polite" className="font-body text-body text-text">
              {adviceText(advice)}
            </Text>
            {isChange && (
              <Button
                label={`Do ${setsText(advice.to)}`}
                name={`of ${advice.exerciseName}`}
                onPress={() => {
                  api.applyPlanAdvice(advice);
                  setAccepted(advice);
                }}
              />
            )}
          </View>
        )
      )}
    </Card>
  );
}
