import { requireOptionalNativeModule, type NativeModule } from "expo";

/** The set the user is expected to do next, as the notification shows it and logs it. */
export interface NotifiedSet {
  /** Says which set this is; a `log` or `amount` action gives it back. */
  token: string;
  /** The Exercise, e.g. "Bench Press". */
  exercise: string;
  /** Where the set stands, e.g. "Set 2 of 3". */
  position: string;
  /** What to do, without its reps when `reps` is given: "60 kg", or "60 s" whole. Null when nothing is to be said. */
  load: string | null;
  /** The reps to do, which the notification can step by one; null for a set not counted in reps, or with none entered. */
  reps: number | null;
  /** The set it is compared with, e.g. "Last time 60 × 8"; null for none. */
  previous: string | null;
  /** The rest that starts when this set is logged while the app's JavaScript is not running; 0 for none. */
  restSeconds: number;
  /** Why that rest is not the prescribed one, as `restNote` of the state says it; null for nothing to say. */
  restNote: string | null;
  /**
   * How long the set is under way before it is probably done and was not logged, when the notification asks whether it is, also
   * without the app's JavaScript. It is under way from the end of the rest, and without one from `countsFrom`.
   */
  doneAfterSeconds: number;
  /**
   * What each rep adds to that time, so that it follows the reps as they are stepped there: it is then the reps times this, and
   * `doneAtLeastSeconds` at least, until it has passed once. 0 where the reps do not decide it.
   */
  donePerRepSeconds: number;
  doneAtLeastSeconds: number;
  /**
   * That time counts no earlier than this: since when its Exercise has been the one to do, 0 where it always has. Without a rest it
   * is the moment the set was begun, and null where nothing says that, as before the first set, which is never asked about.
   */
  countsFrom: number | null;
  /** Whether the set can be logged as it reads. */
  canLog: boolean;
  /** Whether nothing is left to do after it: native code then starts no rest, and says that all sets are logged. */
  last: boolean;
}

/** A rest; held where it was at `pausedAt`, which is null while it is not paused. */
export interface NotifiedRest {
  startedAt: number;
  endsAt: number;
  pausedAt: number | null;
}

/** All the notification of the unfinished Session shows. Times are epoch milliseconds. */
export interface SessionNotificationState {
  /** The Session's title, e.g. "Push A". */
  title: string;
  startedAt: number;
  /** When the last set was logged, from which the time of the next one counts where no rest came between; null before the first. */
  loggedAt: number | null;
  /** The rest running, paused, or over since `endsAt`; null when there is none, or no set after it to rest for. */
  rest: NotifiedRest | null;
  /** Why the rest is not the prescribed one, e.g. "Longer rest: fewer reps than last time"; null for nothing to say. */
  restNote: string | null;
  /** Null once no set is left to log. */
  next: NotifiedSet | null;
  /** What it says once there is no next, e.g. "All sets logged". */
  done: string;
  alert: {
    vibrate: boolean;
    sound: boolean;
    /** Seconds before the rest ends at which a short vibration says to get ready; 0 for none. */
    warningSeconds: number;
  };
}

/**
 * What the user did in the notification, `at` a moment in epoch milliseconds. `rest`: the rest was paused or
 * runs on, and is now `rest`, or was ended (null). `amount`: the next set's reps were stepped to `reps`. `log`: the next set was logged with `reps` (null as in
 * its `NotifiedSet`), and native code has by itself started the rest of `restSeconds` from `at`.
 */
export type SessionNotificationAction =
  | { kind: "rest"; rest: NotifiedRest | null; at: number }
  | { kind: "amount"; token: string; reps: number; at: number }
  | { kind: "log"; token: string; reps: number | null; at: number };

declare class SessionNotificationModule extends NativeModule<{ actions: () => void }> {
  /** Shows the notification, or replaces what it shows, and sets the alarms of its rest. */
  show(state: SessionNotificationState): void;
  /** Takes the notification away with its alarms, and forgets the actions not yet taken. */
  clear(): void;
  /**
   * The actions done since the last call, oldest first. They are kept while the app's JavaScript is not running; the `actions` event
   * says that there are some. The next `show` says that they have been done to the Session: a process that ends before it gives them again.
   */
  takeActions(): SessionNotificationAction[];
  /** Whether Android lets the app set exact alarms, without which the end of a rest may be announced late. */
  canScheduleExactAlarms(): boolean;
  /** Opens the system setting that allows exact alarms. */
  openExactAlarmSettings(): void;
}

/** Null where there is no such module: another platform, or a test. */
export default requireOptionalNativeModule<SessionNotificationModule>("SessionNotification");
