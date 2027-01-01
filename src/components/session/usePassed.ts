import { useCallback, useSyncExternalStore } from "react";
import { AppState } from "react-native";

/**
 * Whether the moment `at`, in epoch milliseconds, has come; false for null. Whoever calls it is drawn again only when that
 * changes. The time is looked at each second, and at once when the app comes back to the front, where the ticks stood still.
 */
export function usePassed(at: number | null): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      if (at === null) return () => undefined;
      let next: ReturnType<typeof setInterval> | undefined;
      const tick = () => {
        clearInterval(next);
        const left = at - Date.now();
        // On the beat of a clock counted to that moment.
        if (left > 0) next = setInterval(tick, left % 1000 || 1000);
        changed();
      };
      tick();
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") tick();
      });
      return () => {
        clearInterval(next);
        subscription.remove();
      };
    },
    [at],
  );
  return useSyncExternalStore(subscribe, () => at !== null && Date.now() >= at);
}
