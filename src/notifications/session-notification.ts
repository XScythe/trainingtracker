import { PermissionsAndroid, Platform } from "react-native";
import native, { type SessionNotificationAction, type SessionNotificationState } from "../../modules/session-notification";

/**
 * The notification of the live Session, which native code draws, counts down and announces the end of a rest from, also with the
 * screen locked or the app gone. Failures (permission refused, no such module) never get in the way of the Session.
 */
function quietly<T>(otherwise: T, action: () => T): T {
  try {
    return action();
  } catch (error) {
    console.warn("Session notification failed", error);
    return otherwise;
  }
}

/** Shows `state`, or takes the notification away for null. */
export const showSession = (state: SessionNotificationState | null): void =>
  quietly(undefined, () => (state ? native?.show(state) : native?.clear()));

/** What the user did in the notification since this was last asked, oldest first. */
export const takeSessionActions = (): SessionNotificationAction[] => quietly([], () => native?.takeActions() ?? []);

/** Calls `listener` when there are actions to take; returns what stops it. */
export const onSessionActions = (listener: () => void): (() => void) =>
  quietly(
    () => undefined,
    () => {
      const subscription = native?.addListener("actions", listener);
      return () => subscription?.remove();
    },
  );

/** Whether a rest's end is announced at the exact moment: Android 12 and later can withhold exact alarms. Yes when it cannot be read. */
export const canAlertOnTime = (): boolean => quietly(true, () => native?.canScheduleExactAlarms() ?? true);

/** Opens the system setting that allows exact alarms. */
export const requestExactAlarmAccess = (): void => quietly(undefined, () => native?.openExactAlarmSettings());

/** Asks once for leave to notify, which Android 13 and later wants; resolves to whether the user gave it. Yes where it is not asked for. */
export async function askToNotify(): Promise<boolean> {
  if (!native || Platform.OS !== "android" || Platform.Version < 33) return true;
  try {
    return (await PermissionsAndroid.request("android.permission.POST_NOTIFICATIONS")) === PermissionsAndroid.RESULTS.GRANTED;
  } catch (error) {
    console.warn("Notification permission not asked", error);
    return true;
  }
}
