import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";

/**
 * Runs `callback` whenever the app returns to the front while the screen is in focus, so that what depends on the date (the week
 * a review is of) is as of now after the app was away over midnight. A screen in focus is also read when it comes into focus;
 * navigation alone does not tell it the day changed.
 */
export function useOnForeground(callback: () => void) {
  useFocusEffect(
    useCallback(() => {
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") callback();
      });
      return () => subscription.remove();
    }, [callback]),
  );
}

/**
 * `read`, once for the first render and again each time the screen comes into focus again or the app returns to the front. The
 * focus the screen opens with is not a second read of what the first render just read.
 */
export function useFocusedRead<T>(read: () => T): T {
  const [value, setValue] = useState(read);
  const fresh = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (fresh.current) fresh.current = false;
      else setValue(read());
    }, [read]),
  );
  useOnForeground(useCallback(() => setValue(read()), [read]));
  return value;
}
