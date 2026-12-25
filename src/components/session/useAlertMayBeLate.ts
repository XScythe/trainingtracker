import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { canAlertOnTime } from "../../notifications/session-notification";

/**
 * Whether the end of a rest may be announced late, for want of exact alarms. Read again on return to the app, where the access may
 * have changed in the system settings.
 */
export function useAlertMayBeLate(): boolean {
  const [onTime, setOnTime] = useState(canAlertOnTime);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setOnTime(canAlertOnTime());
    });
    return () => subscription.remove();
  }, []);
  return !onTime;
}
