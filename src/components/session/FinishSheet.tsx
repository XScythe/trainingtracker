import { Text } from "react-native";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";

/**
 * Asks before a Session is finished with sets still to log, which its `setsLeft` counts: there is no way back into it. One with nothing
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
  return (
    <BottomSheet title={`Finish with ${setsLeft} ${setsLeft === 1 ? "set" : "sets"} left?`} onClose={onClose}>
      <Text className="font-body text-body text-text-muted">What you logged is saved. The sets left are not.</Text>
      <Button label="Continue Session" onPress={onClose} />
      <Button variant="primary" label="Finish now" onPress={onFinish} />
    </BottomSheet>
  );
}
