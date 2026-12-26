import native, { type ReminderPushBack, type WorkoutReminder } from "../../modules/session-notification/workout-reminder";

/**
 * The notification before a workout's time, which native code brings with the app closed and after a restart. Failures never get in the
 * way of the app.
 */
function quietly<T>(otherwise: T, action: () => T): T {
  try {
    return action();
  } catch (error) {
    console.warn("Workout reminder failed", error);
    return otherwise;
  }
}

/** Reminds of `reminder` in place of what was given before, or of nothing for null. */
export const remindOf = (reminder: WorkoutReminder | null): void =>
  quietly(undefined, () => (reminder ? native?.remind(reminder) : native?.clear()));

/** The push-back pressed in the notification since this was last asked; null for none. */
export const takePushBack = (): ReminderPushBack | null => quietly(null, () => native?.takePushBack() ?? null);

/** Calls `listener` when there is a push-back to take; returns what stops it. */
export const onPushedBack = (listener: () => void): (() => void) =>
  quietly(
    () => undefined,
    () => {
      const subscription = native?.addListener("pushedBack", listener);
      return () => subscription?.remove();
    },
  );
