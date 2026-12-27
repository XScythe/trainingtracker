import { Text } from "react-native";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";

/**
 * Asks before a Session is finished while more could be logged, for there is no way back into it: `setsLeft` counts the planned sets
 * not done. One with nothing
 * logged is not finished but discarded: it would count as a day trained, and its report would be empty.
 */
export function FinishSheet({
  nothingLogged,
  setsLeft,
  onFinish,
  onDiscard,
  onClose,
}: {
  nothingLogged: boolean;
  setsLeft: number;
  onFinish: () => void;
  onDiscard: () => void;
  onClose: () => void;
}) {
  if (nothingLogged)
    return (
      <BottomSheet title="Nothing logged yet" onClose={onClose}>
        <Text className="font-body text-body text-text-muted">A Session without a set or cardio is not saved.</Text>
        <Button label="Continue Session" onPress={onClose} />
        <Button variant="danger" label="Discard Session" onPress={onDiscard} />
      </BottomSheet>
    );
  const title = setsLeft === 0 ? "Finish Session?" : `Finish with ${setsLeft} ${setsLeft === 1 ? "set" : "sets"} left?`;
  return (
    <BottomSheet title={title} onClose={onClose}>
      <Text className="font-body text-body text-text-muted">
        {setsLeft === 0 ? "What you logged is saved." : "What you logged is saved. The sets left are not."}
      </Text>
      <Button label="Continue Session" onPress={onClose} />
      <Button variant="primary" label="Finish now" onPress={onFinish} />
    </BottomSheet>
  );
}
