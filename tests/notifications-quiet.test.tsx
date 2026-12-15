import {
  alertRestOver,
  canAlertOnTime,
  cancelRestEnd,
  configureRestNotifications,
  requestExactAlarmAccess,
  scheduleRestEnd,
} from "../src/notifications/rest-notification";

// A screen test that does not mock the notification module runs it for real, over the shared stand-in for
// expo-notifications in `__mocks__/`: it must print nothing, so that a screen's warnings are its own.

it.each<[string, () => Promise<unknown>]>([
  ["configuring", () => configureRestNotifications()],
  ["scheduling a rest's end", () => scheduleRestEnd(Date.now() + 90_000)],
  ["scheduling a rest about to end", () => scheduleRestEnd(Date.now())],
  ["announcing a rest's end", () => alertRestOver()],
  ["cancelling", () => cancelRestEnd()],
  ["reading whether an alert can be on time", () => canAlertOnTime()],
  ["asking for exact alarms", () => requestExactAlarmAccess()],
])("prints no warning on %s", async (_, call) => {
  const printed = [jest.spyOn(console, "warn"), jest.spyOn(console, "error")];
  await call();
  for (const spy of printed) expect(spy).not.toHaveBeenCalled();
});
