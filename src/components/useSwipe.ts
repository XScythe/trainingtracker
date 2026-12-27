import { useRef } from "react";
import type { GestureResponderEvent } from "react-native";

/** How far a finger goes across before it is a swipe and no longer a tap or a scroll, in dp. */
const SWIPE = 24;

/**
 * Responder props for a photo with one before or after it: a swipe across it asks for the next (to the left) or the one before. A tap
 * and a scroll are left to what is under the finger. `turned` is for a photo lying on its side, whose across is the screen's down.
 */
export function useSwipe(onSwipe: (next: boolean) => void, turned = false) {
  const from = useRef({ x: 0, y: 0 });
  const point = ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => (turned ? { x: pageY, y: pageX } : { x: pageX, y: pageY });
  return {
    onStartShouldSetResponderCapture: (event: GestureResponderEvent) => {
      from.current = point(event);
      return false;
    },
    onMoveShouldSetResponderCapture: (event: GestureResponderEvent) => {
      const { x, y } = point(event);
      const across = Math.abs(x - from.current.x);
      return across > SWIPE && across > Math.abs(y - from.current.y) * 1.5;
    },
    onResponderRelease: (event: GestureResponderEvent) => onSwipe(point(event).x < from.current.x),
  };
}
