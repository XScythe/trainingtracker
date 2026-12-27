import { requireOptionalNativeModule, type NativeModule } from "expo";

/**
 * The workout to remind of and the days it is planned for while it is not done. Days and times are the phone's own, so that a
 * journey or a clock change moves the notification with the clock on the wall.
 */
export interface WorkoutReminder {
  /** Which workout it is; a push-back gives it back. */
  workoutTemplateId: string;
  /** e.g. "Upper A at 18:00". */
  title: string;
  /** e.g. "5 Exercises"; empty for nothing to say. */
  text: string;
  /** The address in the app a tap opens. */
  link: string;
  /** The time of day it is planned for, in minutes after midnight, and how many minutes before it the notification comes. */
  time: number;
  minutesBefore: number;
  /** "2026-12-28", in order. The first is the Planned Day, and each after it the one the workout moves to by itself. */
  days: string[];
}

/** The notification's "Tomorrow" was pressed. */
export interface ReminderPushBack {
  workoutTemplateId: string;
  /** The day it is now planned for. */
  day: string;
}

declare class WorkoutReminderModule extends NativeModule<{ pushedBack: () => void }> {
  /** Reminds of this, in place of what was given before. Android sets it again by itself after a restart. */
  remind(reminder: WorkoutReminder): void;
  /** Reminds of nothing, and takes a notification still shown away. */
  clear(): void;
  /**
   * The last push-back since this was asked before; null for none. It is kept while the app's JavaScript is not running; the `pushedBack`
   * event says that there is one. The next `remind` or `clear` says that it is saved: a process that ends before it gives it again.
   */
  takePushBack(): ReminderPushBack | null;
}

/** Null where there is no such module: another platform, or a test. */
export default requireOptionalNativeModule<WorkoutReminderModule>("WorkoutReminder");
