import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** The clock, read when a tick fires, never while rendering. */
const currentTime = () => Date.now();

/**
 * The time in epoch milliseconds, read again every half second while `ticking`, and at once when the app comes back to the front,
 * where the ticks stood still. Only the component that calls it is drawn again.
 */
export function useNow(ticking: boolean): number {
  const [now, setNow] = useState(currentTime);
  useEffect(() => {
    if (!ticking) return;
    const tick = () => setNow(currentTime());
    tick();
    const id = setInterval(tick, 500);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") tick();
    });
    return () => {
      clearInterval(id);
      subscription.remove();
    };
  }, [ticking]);
  return now;
}
