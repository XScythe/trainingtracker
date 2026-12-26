import { useState } from "react";
import { Text, View } from "react-native";
import type { Session } from "../data/sessions";
import { SESSION_EFFORTS, type PlanAdvice, type SessionEffort as Effort, type SetsChange } from "../domain/plan-advice";
import { useAppData } from "./AppDataProvider";
import { sentence } from "./sessionFormat";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import type { IconName } from "./ui/Icon";
import { Scale } from "./ui/Scale";
import { SectionHeader } from "./ui/SectionHeader";

/** The bar's colour at each stage: calm, then a warning, then the end of it. */
const TONES = ["info", "info", "warning", "warning", "danger"] as const;

const LAST_STAGE = 4;
/** Where the first stage, the chosen one and the last are named under the bar. */
const ALIGNED = ["left", "center", "right"] as const;

const setsText = (sets: number) => `${sets} ${sets === 1 ? "set" : "sets"}`;

/** A face for each stage, from easy to maximal. */
const FACES: readonly IconName[] = [
  "emoticon-happy-outline",
  "emoticon-neutral-outline",
  "emoticon-confused-outline",
  "emoticon-sad-outline",
  "emoticon-dead-outline",
];

/** What the answers so far make of the plan: what to do, and in a smaller line why; nothing while there are too few. */
function adviceText(advice: PlanAdvice): { todo?: string; why?: string } {
  switch (advice.kind) {
    case "wait":
      return {};
    case "keep":
      return { todo: "Your sets fit. Keep the plan as it is." };
    case "lighter":
      return { todo: "Use a little less weight next time.", why: "Two very hard Sessions in a row." };
    case "add-set":
      return {
        todo: `Do ${advice.to} sets of ${advice.exerciseName} instead of ${advice.from}.`,
        why: `Room for more. ${sentence(advice.muscle)}: ${setsText(advice.weeklySets)} planned a week, below your target.`,
      };
    case "remove-set":
      return {
        todo: `Do ${advice.to} sets of ${advice.exerciseName} instead of ${advice.from}.`,
        why: `Two very hard Sessions in a row. ${sentence(advice.muscle)} stays within your target.`,
      };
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
  const { todo, why } = accepted
    ? { todo: `${accepted.exerciseName}: ${setsText(accepted.to)} from next time.` }
    : advice
      ? adviceText(advice)
      : {};
  return (
    <Card testID="session-effort">
      <SectionHeader title="How hard was it?" />
      <Scale
        filled
        tone={at < 0 ? "info" : (TONES[at] ?? "info")}
        stages={SESSION_EFFORTS.map(({ effort, label }, i) => ({ value: effort, icon: FACES[i], accessibilityLabel: `${label} Session` }))}
        selected={session.effort}
        onChoose={answer}
      />
      {/* To a screen reader the stages are named by their buttons. */}
      <View accessible={false} importantForAccessibility="no-hide-descendants" className="flex-row">
        {/* The ends of the bar are always named, and the stage chosen between them in the middle: the bar keeps its place. */}
        {[SESSION_EFFORTS[0], at > 0 && at < LAST_STAGE ? chosen : undefined, SESSION_EFFORTS[LAST_STAGE]].map((stage, i) => (
          <Text
            key={i}
            style={{ textAlign: ALIGNED[i] }}
            className={`flex-1 text-caption ${stage && stage === chosen ? "font-strong text-text" : "font-body text-text-muted"}`}
          >
            {stage?.label}
          </Text>
        ))}
      </View>
      {(todo || why) && (
        <View testID="plan-advice" accessibilityLiveRegion="polite" className="gap-1">
          {todo && <Text className="font-strong text-body text-text">{todo}</Text>}
          {why && <Text className="font-body text-caption text-text-muted">{why}</Text>}
        </View>
      )}
      {!accepted && isChange && (
        <Button
          label={`Do ${setsText(advice.to)}`}
          name={`of ${advice.exerciseName}`}
          onPress={() => {
            api.applyPlanAdvice(advice);
            setAccepted(advice);
          }}
        />
      )}
    </Card>
  );
}
