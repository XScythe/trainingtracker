import { useEffect, useEffectEvent } from "react";
import { Text, View } from "react-native";
import { Button } from "./Button";

/** How long a snackbar stays. */
const SHOWN_MS = 8000;

/**
 * Says what was just done and offers to take it back, then goes by itself: instead of asking before something that can be
 * restored. `name` completes the action's accessible name. Give it a `key` per thing done, so each gets its full time.
 */
export function Snackbar({
  message,
  actionLabel,
  name,
  onAction,
  onDismiss,
}: {
  message: string;
  actionLabel: string;
  name: string;
  onAction: () => void;
  onDismiss: () => void;
}) {
  const dismiss = useEffectEvent(onDismiss);
  useEffect(() => {
    const id = setTimeout(() => dismiss(), SHOWN_MS);
    return () => clearTimeout(id);
  }, []);
  return (
    <View
      accessibilityLiveRegion="polite"
      className="flex-row items-center gap-3 rounded-card border border-border bg-surface-raised py-1 pl-3 pr-1"
    >
      <Text className="flex-1 font-body text-body text-text">{message}</Text>
      <Button label={actionLabel} name={name} onPress={onAction} />
    </View>
  );
}
