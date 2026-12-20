// The system's notifications are native, and jest-expo's stand-ins answer nothing, so the Rest Timer's notification would
// warn on every screen test. Applied to every screen test: everything is allowed and nothing is delivered.
export const AndroidImportance = { MAX: 5 };
export const SchedulableTriggerInputTypes = { DATE: "date" };

export const setNotificationHandler = () => {};
export const setNotificationChannelAsync = async () => null;
export const getPermissionsAsync = async () => ({ granted: true, canAskAgain: true });
export const requestPermissionsAsync = async () => ({ granted: true });
export const getExactAlarmPermissionsAsync = async () => ({ granted: true });
export const requestExactAlarmPermissionsAsync = async () => ({ granted: true });
export const scheduleNotificationAsync = async () => "rest-timer";
export const cancelScheduledNotificationAsync = async () => {};
export const dismissNotificationAsync = async () => {};
