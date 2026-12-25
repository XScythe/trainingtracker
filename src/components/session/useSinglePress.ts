import { useRef } from "react";
import type { GestureResponderEvent } from "react-native";

/** A second press this soon after one is the same tap, made twice by an unsteady thumb. */
const SAME_TAP_MS = 500;

/**
 * Wraps what a button does so that a double tap does it once, for a button that has become the next one by the second tap. Every
 * button wrapped by the same call counts as one. The time is the touch's own: a screen reader's press has none and always counts.
 */
export function useSinglePress() {
  const last = useRef(-Infinity);
  return (action: () => void) => (event: GestureResponderEvent) => {
    const { timestamp } = event.nativeEvent;
    if (timestamp - last.current < SAME_TAP_MS) return;
    last.current = timestamp;
    action();
  };
}
