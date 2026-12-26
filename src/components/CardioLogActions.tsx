import { useRouter } from "expo-router";
import type { CardioLog } from "../data/sessions";
import { RoundButton } from "./ui/RoundButton";

/** The ways to put a Cardio Log right, beside it: a pencil and a bin. */
export function CardioLogActions({ sessionId, log, onDelete }: { sessionId: string; log: CardioLog; onDelete: (id: string) => void }) {
  const router = useRouter();
  const name = log.exerciseName ?? log.exerciseId;
  return (
    <>
      <RoundButton
        look="plain"
        icon="pencil-outline"
        accessibilityLabel={`Edit ${name}`}
        onPress={() => router.push({ pathname: "/sessions/[id]/edit-cardio", params: { id: sessionId, cardioLogId: log.id } })}
      />
      <RoundButton look="danger" icon="trash-can-outline" accessibilityLabel={`Delete ${name}`} onPress={() => onDelete(log.id)} />
    </>
  );
}
