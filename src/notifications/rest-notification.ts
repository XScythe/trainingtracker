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

/** Schedules (or reschedules) the notification for the moment the rest ends, `endsAt` in epoch milliseconds. */
export function scheduleRestEnd(endsAt: number): Promise<void> {
  return quietly(async () => {
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) await Notifications.requestPermissionsAsync();
    await Notifications.scheduleNotificationAsync({
      identifier: IDENTIFIER,
      content: { title: "Rest over", body: "Time for your next set.", sound: "default", vibrate: VIBRATION },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: endsAt, channelId: CHANNEL_ID },
    });
  });
}

/** Cancels the pending notification, and clears one already delivered. */
export function cancelRestEnd(): Promise<void> {
  return quietly(async () => {
    await Notifications.cancelScheduledNotificationAsync(IDENTIFIER);
    await Notifications.dismissNotificationAsync(IDENTIFIER);
  });
}
