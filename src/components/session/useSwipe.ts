import { useRef } from "react";
import type { GestureResponderEvent } from "react-native";

/** How far a finger goes before it is a swipe and no longer a tap, and how far it must have gone when it is lifted, in dp. */
const STARTS_AT = 16;
const COUNTS_AT = 72;

/** Props for a view that hears a swipe up or down over it; taps go on to what is in it. Every swipe has a button that does the same. */
export function useSwipe({ onUp, onDown }: { onUp: () => void; onDown: () => void }) {
  const from = useRef({ x: 0, y: 0 });
  const begin = ({ nativeEvent }: GestureResponderEvent) => {
    from.current = { x: nativeEvent.pageX, y: nativeEvent.pageY };
    return false;
  };
  return {
    onStartShouldSetResponderCapture: begin,
    onMoveShouldSetResponderCapture: ({ nativeEvent }: GestureResponderEvent) => {
      const across = Math.abs(nativeEvent.pageX - from.current.x);
      const along = Math.abs(nativeEvent.pageY - from.current.y);
      return along > STARTS_AT && along > across * 1.5;
    },
    onResponderRelease: ({ nativeEvent }: GestureResponderEvent) => {
      const by = nativeEvent.pageY - from.current.y;
      if (by <= -COUNTS_AT) onUp();
      else if (by >= COUNTS_AT) onDown();
    },
  };
}
