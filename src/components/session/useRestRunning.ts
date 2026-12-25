import { useEffect, useState } from "react";
import { AppState } from "react-native";
import type { Rest } from "../../domain/rest-timer";

/** The clock, read when something happens, never while rendering. */
const currentTime = () => Date.now();

/** Whether the user still rests, also while the rest is paused: heard when it starts and ends, and when the app comes back, without a tick in between. */
export function useRestRunning(rest: Rest | null): boolean {
  const [now, setNow] = useState(currentTime);
  const endsAt = rest?.endsAt;
  const paused = rest?.pausedAt !== undefined;
  useEffect(() => {
    if (endsAt === undefined || paused) return;
    const read = () => setNow(currentTime());
    // A timer may fire a hair early.
    const timeout = setTimeout(() => setNow(Math.max(currentTime(), endsAt)), Math.max(0, endsAt - currentTime()));
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") read();
    });
    return () => {
      clearTimeout(timeout);
      subscription.remove();
    };
  }, [endsAt, paused]);
  return endsAt !== undefined && (paused || now < endsAt);
}
