import { useRef } from "react";
import type { GestureResponderEvent } from "react-native";

/** How far a finger goes before it is a swipe and no longer a tap, and how far it must have gone when it is lifted, in dp. */
const STARTS_AT = 16;
const COUNTS_AT = 72;
/** How much further it goes one way than the other, to be a swipe that way. */
const STRAIGHT = 1.5;

type Swipes = Partial<Record<"onUp" | "onDown" | "onLeft" | "onRight", (() => void) | undefined>>;

/** Props for a view that hears a swipe over it, up, down or to a side; taps go on to what is in it. Every swipe has a button that does the same. */
export function useSwipe({ onUp, onDown, onLeft, onRight }: Swipes) {
  const from = useRef({ x: 0, y: 0 });
  const begin = ({ nativeEvent }: GestureResponderEvent) => {
    from.current = { x: nativeEvent.pageX, y: nativeEvent.pageY };
    return false;
  };
  const moved = ({ nativeEvent }: GestureResponderEvent) => ({
    x: nativeEvent.pageX - from.current.x,
    y: nativeEvent.pageY - from.current.y,
  });
  return {
    onStartShouldSetResponderCapture: begin,
    onMoveShouldSetResponderCapture: (event: GestureResponderEvent) => {
      const { x, y } = moved(event);
      const [less, more] = [Math.abs(x), Math.abs(y)].sort((a, b) => a - b) as [number, number];
      return more > STARTS_AT && more > less * STRAIGHT;
    },
    onResponderRelease: (event: GestureResponderEvent) => {
      const { x, y } = moved(event);
      const sideways = Math.abs(x) > Math.abs(y);
      const by = sideways ? x : y;
      if (Math.abs(by) < COUNTS_AT) return;
      const heard = sideways ? (by < 0 ? onLeft : onRight) : by < 0 ? onUp : onDown;
      heard?.();
    },
  };
}
