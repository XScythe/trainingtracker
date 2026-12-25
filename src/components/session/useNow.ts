import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** The clock, read when a tick fires, never while rendering. */
const currentTime = () => Date.now();

/**
 * The time in epoch milliseconds, read again once a second at `beat` and every whole second before and after it, and at once when
 * the app comes back to the front, where the ticks stood still; null stops the ticks. Clocks on the same beat turn over together,
 * so that the screen is still in between. Only the component that calls it is drawn again.
 */
export function useNow(beat: number | null): number {
  const [now, setNow] = useState(currentTime);
  // A rest made longer by the set before it leaves its beat as it was.
  const phase = beat === null ? null : beat % 1000;
  useEffect(() => {
    if (phase === null) return;
    let next: ReturnType<typeof setInterval> | undefined;
    const tick = () => {
      const time = currentTime();
      setNow(time);
      clearInterval(next);
      // Set anew at each tick, since a timer that fires a little late every time would drift off the beat.
      next = setInterval(tick, 1000 - ((time - phase) % 1000));
    };
    tick();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") tick();
    });
    return () => {
      clearInterval(next);
      subscription.remove();
    };
  }, [phase]);
  return now;
}
