import { Text } from "react-native";
import { BottomSheet } from "./BottomSheet";
import { Button } from "./Button";

/**
 * Asks before something is destroyed that cannot be brought back, or more at once than a glance shows. It comes over the screen, so nothing on it moves for the question.
 * `message` says what goes with it; `name` completes both buttons' accessible names.
 */
export function ConfirmSheet({
  title,
  message,
  confirmLabel,
  name,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  name: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet title={title} onClose={onClose}>
      <Text className="font-body text-body text-text">{message}</Text>
      <Button
        variant="danger"
        label={confirmLabel}
        name={name}
        onPress={() => {
          onClose();
          onConfirm();
        }}
      />
      <Button label="Keep" name={name} onPress={onClose} />
    </BottomSheet>
  );
}
