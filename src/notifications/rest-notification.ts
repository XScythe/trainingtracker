import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

/** One notification stands for the one Rest Timer: scheduling again under this id replaces it. */
const IDENTIFIER = "rest-timer";
const CHANNEL_ID = "rest-timer";
const VIBRATION = [0, 400, 200, 400];

/**
 * Where a rest's end is announced: a local notification the system delivers at the right moment even
 * with the screen locked or the app in the background or killed. Failures (permission refused, no
 * notification support) never get in the way of the Session; the countdown on screen still runs.
 */
const quietly = async (action: () => Promise<unknown>) => {
  try {
    await action();
  } catch (error) {
    console.warn("Rest Timer notification failed", error);
  }
};

/**
 * Sets up how notifications are shown: also while the app is open, with sound, and on Android in a
 * high-importance channel that vibrates. Call once when the app starts.
 */
export function configureRestNotifications(): Promise<void> {
  return quietly(async () => {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: "Rest Timer",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: VIBRATION,
        sound: "default",
      });
    }
  });
}

const CONTENT = { title: "Rest over", body: "Time for your next set.", sound: "default", vibrate: VIBRATION };

/** Counts the updates of the Rest Timer's notification: only the newest may still reach the system. */
let newest = 0;
/** The system calls of the updates, one after another, so a slow one never lands after a later one. */
let systemCalls: Promise<unknown> = Promise.resolve();

/**
 * Makes one update of the notification: `prepare` may take its time (a permission dialog) without holding others
 * up, then `apply` runs in turn, unless a later update has been asked for meanwhile.
 */
function update(prepare: () => Promise<void>, apply: () => Promise<unknown>): Promise<void> {
  const mine = ++newest;
  return quietly(async () => {
    await prepare();
    const turn = systemCalls.then(() => (mine === newest ? apply() : undefined));
    systemCalls = turn.catch(() => undefined);
    await turn;
  });
}

const askToNotify = () =>
  quietly(async () => {
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) await Notifications.requestPermissionsAsync();
  });

/** Replaces the pending notification with one delivered now. */
const announceNow = async () => {
  await Notifications.cancelScheduledNotificationAsync(IDENTIFIER);
  await Notifications.scheduleNotificationAsync({ identifier: IDENTIFIER, content: CONTENT, trigger: { channelId: CHANNEL_ID } });
};

/**
 * A rest ending sooner than this is announced at once. The system drops, without a sound, a date that has passed
 * when it arrives, and a rest with a sliver left (or one that ended behind a permission dialog) would get there late.
 */
const SOONEST_SCHEDULE_MS = 1000;

/** Schedules (or reschedules) the notification for the moment the rest ends, `endsAt` in epoch milliseconds. */
export function scheduleRestEnd(endsAt: number): Promise<void> {
  // The time left is read when the system call is made, after any wait for the permission or for earlier updates.
  return update(askToNotify, () =>
    endsAt - Date.now() < SOONEST_SCHEDULE_MS
      ? announceNow()
      : Notifications.scheduleNotificationAsync({
          identifier: IDENTIFIER,
          content: CONTENT,
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: endsAt, channelId: CHANNEL_ID },
        }),
  );
}

/** Announces at once that the rest is over, in place of the pending notification. */
export function alertRestOver(): Promise<void> {
  return update(askToNotify, announceNow);
}

/** Cancels the pending notification, and clears one already delivered. */
export function cancelRestEnd(): Promise<void> {
  return update(
    async () => undefined,
    async () => {
      await Notifications.cancelScheduledNotificationAsync(IDENTIFIER);
      await Notifications.dismissNotificationAsync(IDENTIFIER);
    },
  );
}

/**
 * Whether the system delivers the notification at the exact moment. Android 12 and later can withhold exact
 * alarms, and then it may come late. When this cannot be read, nothing is claimed: the answer is yes.
 */
export async function canAlertOnTime(): Promise<boolean> {
  try {
    return (await Notifications.getExactAlarmPermissionsAsync()).granted;
  } catch (error) {
    console.warn("Rest Timer exact alarm access unknown", error);
    return true;
  }
}

/** Opens the system setting that allows exact alarms. */
export function requestExactAlarmAccess(): Promise<void> {
  return quietly(() => Notifications.requestExactAlarmPermissionsAsync());
}
