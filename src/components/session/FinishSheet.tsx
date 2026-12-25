import { Text } from "react-native";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";

/** Asks before a Session is finished with sets still to log, which its `setsLeft` counts: there is no way back into it. */
export function FinishSheet({ setsLeft, onFinish, onClose }: { setsLeft: number; onFinish: () => void; onClose: () => void }) {
  return (
    <BottomSheet title={`Finish with ${setsLeft} ${setsLeft === 1 ? "set" : "sets"} left?`} onClose={onClose}>
      <Text className="font-body text-body text-text-muted">What you logged is saved. The sets left are not.</Text>
      <Button label="Continue Session" onPress={onClose} />
      <Button variant="primary" label="Finish now" onPress={onFinish} />
    </BottomSheet>
  );
}
