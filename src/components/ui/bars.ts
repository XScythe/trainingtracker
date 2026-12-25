import { useCallback, useEffect, useRef, useSyncExternalStore, type ComponentRef, type RefObject } from "react";
import { AccessibilityInfo, Animated, type NativeScrollEvent, type NativeSyntheticEvent, type View } from "react-native";

// The header and the tab bar stand over what scrolls, and leave together: away as it is read on, back as it is gone back in. One
// screen is scrolled at a time, so there is one state for them all.

/** How far a scroll goes one way before the bars follow, in dp: less is a finger settling. */
const TURN = 16;
/** A screen that scrolls less than this keeps its bars: they would leave for nothing. */
const WORTH_HIDING = 96;
const SLIDE_MS = 220;
const EASE_OUT = (t: number) => 1 - (1 - t) ** 3;

/** 0 while the bars show, 1 once they are gone. */
export const barsGone = new Animated.Value(0);
let gone = false;

export function showBars(shown = true) {
  if (gone === !shown) return;
  gone = !shown;
  Animated.timing(barsGone, { toValue: gone ? 1 : 0, duration: SLIDE_MS, easing: EASE_OUT, useNativeDriver: true }).start();
}

/** With a screen reader there is no scroll to bring them back by, so they stay. */
let readAloud = false;
const setReadAloud = (enabled: boolean) => {
  readAloud = enabled;
  if (enabled) showBars();
};
export function useBarsForScreenReader() {
  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then(setReadAloud, () => {});
    const subscription = AccessibilityInfo.addEventListener("screenReaderChanged", setReadAloud);
    return () => subscription.remove();
  }, []);
}

/** For the `onScroll` of what fills a screen; `onOver` says whether anything has gone under the header. With `stay` nothing hides them. */
export function useBarsOnScroll(onOver?: (over: boolean) => void, stay = false) {
  useEffect(() => {
    if (stay) showBars();
  }, [stay]);
  const last = useRef({ y: 0, travelled: 0, over: false });
  return useCallback(
    ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }: NativeSyntheticEvent<NativeScrollEvent>) => {
      const now = last.current;
      const end = contentSize.height - layoutMeasurement.height;
      const y = Math.max(0, Math.min(contentOffset.y, end));
      const step = y - now.y;
      now.y = y;
      now.travelled = Math.sign(step) === Math.sign(now.travelled) ? now.travelled + step : step;
      const over = y > 4;
      if (over !== now.over) {
        now.over = over;
        onOver?.(over);
      }
      if (stay || readAloud || end < WORTH_HIDING) return;
      // At the end there is nothing left to read on to.
      if (y < TURN || y >= end - 1 || now.travelled < -TURN) showBars();
      else if (now.travelled > TURN) showBars(false);
    },
    [onOver, stay],
  );
}

let target: RefObject<ComponentRef<typeof View> | null> | null = null;
const listeners = new Set<() => void>();
/** The screen the tab bar stands over, which its glass blurs. */
export function setBlurTarget(next: RefObject<ComponentRef<typeof View> | null>) {
  target = next;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useBlurTarget = () => useSyncExternalStore(subscribe, () => target);
