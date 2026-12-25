import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import * as Notifications from "expo-notifications";
import { AppState, type AppStateStatus } from "react-native";
import appConfig from "../app.json";
import TrainScreen from "../app/(tabs)/(train)/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { SessionScreen } from "../src/components/SessionScreen";
import { SettingsScreen } from "../src/components/SettingsScreen";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import { alertRestOver, cancelRestEnd, scheduleRestEnd } from "../src/notifications/rest-notification";
import { footerLayout } from "./support/layout";
import { chooseSet, nextSet, tapLog } from "./support/set-table";

jest.mock("expo-router", () => ({
  Link: () => null,
  useFocusEffect: () => undefined,
  useSegments: () => [],
  useGlobalSearchParams: () => ({}),
  useRouter: () => ({ push: jest.fn(), dismissTo: jest.fn(), replace: jest.fn() }),
}));
jest.mock("expo-notifications", () => ({
  AndroidImportance: { MAX: 5 },
  SchedulableTriggerInputTypes: { DATE: "date" },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getExactAlarmPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestExactAlarmPermissionsAsync: jest.fn(async () => ({ granted: true })),
  scheduleNotificationAsync: jest.fn(async () => "rest-timer"),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  dismissNotificationAsync: jest.fn(async () => undefined),
}));
jest.setTimeout(60000);

const START = new Date("2026-03-02T10:00:00Z").getTime();
const exercise = (name: string, loadType: LoadType = "external"): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: "dumbbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType,
  unilateral: false,
  cues: [],
});

/** Home dumbbells; a Hypertrophy Program whose Upper A has Bench Press and Fly, each resting 2:30. Curl is in no template. */
const setup = () => {
  const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press"), exercise("Fly"), exercise("Curl")]);
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("home-dumbbells"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  api.addExerciseSlot(upper.id, "Bench_Press");
  api.addExerciseSlot(upper.id, "Fly");
  return { api, upper };
};

const openSession = (api: AppDataApi, sessionId: string) =>
  render(
    <AppDataProvider api={api}>
      <SessionScreen sessionId={sessionId} />
    </AppDataProvider>,
  );
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const recordSet = async (name: string) => {
  const set = await nextSet(name);
  await fireEvent.changeText(screen.getByLabelText(`Load (kg) ${set}`), "40");
  await fireEvent.changeText(screen.getByLabelText(`Reps ${set}`), "8");
  await tapLog(name);
};
const advance = (seconds: number) => act(() => jest.advanceTimersByTime(seconds * 1000));
const remaining = () => screen.getByTestId("rest-timer");
const scheduled = jest.mocked(Notifications.scheduleNotificationAsync);

/** What the system holds for the Rest Timer: the moment of the pending alert, and the alerts delivered at once. */
const system = { pending: null as number | null, alerts: 0 };
const fakeSystem = () => {
  system.pending = null;
  system.alerts = 0;
  scheduled.mockImplementation(async (request) => {
    const trigger = request.trigger as { type?: string; date?: number };
    // As Android does: a date that has already passed replaces the pending alert with nothing, silently.
    if (trigger.type === "date") system.pending = trigger.date! < Date.now() ? null : trigger.date!;
    else system.alerts += 1;
    return "rest-timer";
  });
  jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementation(async () => {
    system.pending = null;
  });
  jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => ({ granted: true, canAskAgain: true }) as never);
  jest.mocked(Notifications.getExactAlarmPermissionsAsync).mockImplementation(async () => ({ granted: true }) as never);
};
/** Lets the notification calls started so far run as far as they can. */
const settle = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
/** Makes the next call of a mocked system function wait until released. */
// oxlint-disable-next-line typescript/no-explicit-any
const hold = (fn: (...args: any[]) => Promise<unknown>) => {
  const mocked = jest.mocked(fn);
  const run = mocked.getMockImplementation()!;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  mocked.mockImplementationOnce(async (...args) => {
    await gate;
    return run(...args);
  });
  return release;
};

beforeEach(() => {
  // Only the clock and intervals are faked; the test renderer needs real timeouts to settle.
  jest.useFakeTimers({
    now: START,
    doNotFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate", "nextTick", "queueMicrotask"],
  });
  jest.clearAllMocks();
  fakeSystem();
});
afterEach(() => jest.useRealTimers());

describe("Rest Timer on the Session screen", () => {
  it("starts with the prescribed rest when a set is recorded, and counts down", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    expect(screen.queryByTestId("rest-timer")).toBeNull();

    await recordSet("Bench Press");
    expect(remaining()).toHaveTextContent("2:30");
    await advance(30);
    expect(remaining()).toHaveTextContent("2:00");
  });

  it("schedules a notification for when the rest ends, in a channel that vibrates and plays a sound", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    expect(scheduled).toHaveBeenCalledTimes(1);
    expect(scheduled.mock.calls[0][0]).toMatchObject({
      identifier: "rest-timer",
      content: { sound: "default" },
      trigger: { type: "date", date: START + 150_000, channelId: "rest-timer" },
    });
  });

  it("adds and subtracts 15 seconds, rescheduling the notification each time", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");

    await press("Add 15 seconds");
    expect(remaining()).toHaveTextContent("2:45");
    expect(scheduled).toHaveBeenLastCalledWith(expect.objectContaining({ trigger: expect.objectContaining({ date: START + 165_000 }) }));
    await press("Subtract 15 seconds");
    await press("Subtract 15 seconds");
    expect(remaining()).toHaveTextContent("2:15");
    expect(scheduled).toHaveBeenLastCalledWith(expect.objectContaining({ trigger: expect.objectContaining({ date: START + 135_000 }) }));
  });

  it("never subtracts below zero: it finishes the rest instead", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await advance(145);
    await press("Subtract 15 seconds");
    expect(remaining()).toHaveTextContent(/^Rest over/);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith("rest-timer");
  });

  it("draws only the running countdown in the 40 sp number: the status that it is over is on its own scale", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    const classes = () => String(remaining().props.className).split(" ");
    expect(classes()).toContain("text-timer");
    await advance(150);
    expect(remaining()).toHaveTextContent(/^Rest over/);
    expect(classes()).not.toContain("text-timer");
    expect(classes()).toContain("text-heading");
  });

  it.each<{ how: string; end: () => Promise<unknown> }>([
    { how: "15 s are taken off what is left of it", end: async () => (await advance(145), press("Subtract 15 seconds")) },
    {
      how: "time is added and it passes too",
      end: async () => (await press("Add 15 seconds"), advance(165)),
    },
    { how: "it passed long ago", end: () => advance(3600) },
  ])("keeps the status on the heading scale when the rest is over because $how", async ({ end }) => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await end();
    expect(remaining()).toHaveTextContent(/^Rest over/);
    expect(String(remaining().props.className).split(" ")).not.toContain("text-timer");
  });

  it("shows the rest over once the time has passed", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await advance(150);
    expect(remaining()).toHaveTextContent(/^Rest over/);
  });

  it("skips the rest, cancelling the notification", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await press("Skip rest");
    expect(screen.queryByTestId("rest-timer")).toBeNull();
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith("rest-timer");
    expect(api.getSession(session.id)?.rest).toBeNull();
  });

  it("restarts the rest from a later set", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await advance(100);
    await tapLog("Bench Press");
    expect(remaining()).toHaveTextContent("2:30");
  });

  it("shows the correct remaining time when the app is reopened mid-rest", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const first = await openSession(api, session.id);
    await recordSet("Bench Press");
    await first.unmount();

    jest.setSystemTime(START + 60_000);
    await openSession(api, session.id);
    expect(remaining()).toHaveTextContent("1:30");
    await advance(30);
    expect(remaining()).toHaveTextContent("1:00");
  });

  it("reopens to a finished rest when the time passed while the app was closed", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const first = await openSession(api, session.id);
    await recordSet("Bench Press");
    await first.unmount();
    jest.setSystemTime(START + 600_000);
    await openSession(api, session.id);
    expect(remaining()).toHaveTextContent(/^Rest over/);
  });

  it("starts after the set of the last Exercise of a Superset only", async () => {
    const { api, upper } = setup();
    api.groupSuperset(
      upper.id,
      api.listExerciseSlots(upper.id).map((s) => s.id),
    );
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    expect(screen.queryByTestId("rest-timer")).toBeNull();
    expect(scheduled).not.toHaveBeenCalled();
    await recordSet("Fly");
    expect(remaining()).toHaveTextContent("2:30");
  });

  it("uses the default rest from settings for a freestyle Exercise", async () => {
    const { api } = setup();
    api.setDefaultRestSeconds(45);
    const session = api.startSession();
    api.addSessionExercise(session.id, "Fly");
    await openSession(api, session.id);
    await recordSet("Fly");
    expect(remaining()).toHaveTextContent("0:45");
  });

  it("clears the rest when the Session is finished", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await press("Finish Session");
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith("rest-timer");
    expect(api.getSession(session.id)?.rest).toBeNull();
  });
});

describe("default rest setting", () => {
  it("is shown and changed in 15 second steps, never below zero", async () => {
    const { api } = setup();
    await render(
      <AppDataProvider api={api}>
        <SettingsScreen />
      </AppDataProvider>,
    );
    expect(screen.getByTestId("default-rest")).toHaveTextContent("Default rest 1:30");
    await press("Add 15 seconds to the default rest");
    expect(screen.getByTestId("default-rest")).toHaveTextContent("Default rest 1:45");
    expect(api.getDefaultRestSeconds()).toBe(105);
    for (let i = 0; i < 8; i++) await press("Subtract 15 seconds from the default rest");
    expect(screen.getByTestId("default-rest")).toHaveTextContent("Default rest 0:00");
    expect(api.getDefaultRestSeconds()).toBe(0);
  });

  it("has the switch that keeps every rest as prescribed", async () => {
    const { api, upper } = setup();
    await render(
      <AppDataProvider api={api}>
        <SettingsScreen />
      </AppDataProvider>,
    );
    const adapt = () => screen.getByRole("switch", { name: "Adapt the rest to each set" });
    expect(adapt()).toBeChecked();
    await fireEvent.press(adapt());
    expect(adapt()).not.toBeChecked();
    await screen.unmount();

    await openSession(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await chooseSet("Bench Press", "Failure");
    await recordSet("Bench Press");
    expect(remaining()).toHaveTextContent("2:30");
  });
});

describe("exact alarms", () => {
  const exact = jest.mocked(Notifications.getExactAlarmPermissionsAsync);
  const deny = () => exact.mockImplementation(async () => ({ granted: false }) as never);
  const notice = () => screen.queryByText(/alert may be late/);
  // oxlint-disable-next-line typescript/unbound-method
  const listen = jest.mocked(AppState.addEventListener);
  /** The app coming back to the front, as after the system settings screen. */
  const comeBack = async () => {
    for (const [, listener] of listen.mock.calls) {
      await act(async () => (listener as (state: AppStateStatus) => void)("active"));
    }
    await settle();
  };

  it("are declared for Android 12 (SCHEDULE_EXACT_ALARM) and 13 up (USE_EXACT_ALARM)", () => {
    expect(appConfig.expo.android).toMatchObject({
      permissions: expect.arrayContaining(["android.permission.SCHEDULE_EXACT_ALARM", "android.permission.USE_EXACT_ALARM"]),
    });
  });

  it("show no warning when allowed", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await settle();
    expect(remaining()).toHaveTextContent("2:30");
    expect(notice()).toBeNull();
  });

  it("when withheld, warn that the alert may be late, still schedule it, and offer the system setting", async () => {
    deny();
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await settle();
    expect(notice()).toBeTruthy();
    expect(system.pending).toBe(START + 150_000);
    expect(Notifications.requestExactAlarmPermissionsAsync).not.toHaveBeenCalled();
    await press("Allow exact alarms");
    expect(Notifications.requestExactAlarmPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it("once allowed, set the pending alert again and drop the warning", async () => {
    deny();
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await settle();
    scheduled.mockClear();
    exact.mockImplementation(async () => ({ granted: true }) as never);
    await comeBack();
    expect(notice()).toBeNull();
    expect(scheduled).toHaveBeenCalledTimes(1);
    expect(system.pending).toBe(START + 150_000);
  });

  it("still withheld on return, keep the warning and leave the alert alone", async () => {
    deny();
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await settle();
    scheduled.mockClear();
    await comeBack();
    expect(notice()).toBeTruthy();
    expect(scheduled).not.toHaveBeenCalled();
  });

  const laterActions = ["Add 15 seconds", "Subtract 15 seconds", "Skip rest", "Finish Session"];
  const held = [
    { at: "the access lookup", fn: () => Notifications.getExactAlarmPermissionsAsync },
    { at: "the permission lookup", fn: () => Notifications.getPermissionsAsync },
    { at: "the system call", fn: () => Notifications.scheduleNotificationAsync },
  ].flatMap((gate) => laterActions.map((button) => ({ ...gate, button })));

  it.each(held)("set again, held at $at, does not override a later $button", async ({ fn, button }) => {
    deny();
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await settle();
    exact.mockImplementation(async () => ({ granted: true }) as never);
    const release = hold(fn() as never);
    await comeBack();
    await press(button);
    await settle();
    release();
    await settle();
    expect(system.pending).toBe(api.getSession(session.id)!.rest?.endsAt ?? null);
  });

  it("warn for a freestyle rest and for a resumed one", async () => {
    deny();
    const { api } = setup();
    const session = api.startSession();
    api.addSessionExercise(session.id, "Curl");
    const first = await openSession(api, session.id);
    await recordSet("Curl");
    await settle();
    expect(notice()).toBeTruthy();
    await first.unmount();
    await openSession(api, session.id);
    await settle();
    expect(notice()).toBeTruthy();
  });

  it("do not warn without a running rest", async () => {
    deny();
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await settle();
    expect(notice()).toBeNull();
    await recordSet("Bench Press");
    await advance(150);
    await settle();
    expect(remaining()).toHaveTextContent(/^Rest over/);
    expect(notice()).toBeNull();
  });

  it("do not get in the way when the access cannot be read", async () => {
    exact.mockImplementation(async () => {
      throw new Error("unavailable");
    });
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await settle();
    expect(remaining()).toHaveTextContent("2:30");
    expect(system.pending).toBe(START + 150_000);
    expect(notice()).toBeNull();
    warn.mockRestore();
  });
});

describe("subtracting a rest to its end", () => {
  const cases = [
    { title: "exactly 15 seconds left", elapsed: 135, presses: 1 },
    { title: "5 seconds left", elapsed: 145, presses: 1 },
    { title: "half a second left", elapsed: 149.5, presses: 1 },
    { title: "repeated presses", elapsed: 110, presses: 3 },
  ];
  it.each(cases)("announces it at once, once: $title", async ({ elapsed, presses }) => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await advance(elapsed);
    for (let i = 0; i < presses; i++) await press("Subtract 15 seconds");
    await settle();
    expect(remaining()).toHaveTextContent(/^Rest over/);
    expect(system).toEqual({ pending: null, alerts: 1 });
    expect(scheduled).toHaveBeenLastCalledWith(
      expect.objectContaining({
        identifier: "rest-timer",
        content: expect.objectContaining({ sound: "default", vibrate: expect.any(Array) }),
        trigger: { channelId: "rest-timer" },
      }),
    );
  });

  it("announces a freestyle rest and a resumed one", async () => {
    const { api } = setup();
    api.setDefaultRestSeconds(15);
    const session = api.startSession();
    api.addSessionExercise(session.id, "Curl");
    const first = await openSession(api, session.id);
    await recordSet("Curl");
    await press("Subtract 15 seconds");
    await settle();
    expect(system).toEqual({ pending: null, alerts: 1 });
    await tapLog("Curl");
    await first.unmount();
    await openSession(api, session.id);
    await press("Subtract 15 seconds");
    await settle();
    expect(system).toEqual({ pending: null, alerts: 2 });
  });

  it.each(["Subtract 15 seconds", "Add 15 seconds"])(
    "does not announce again, or revive it, when it ended before the screen caught up: %s",
    async (button) => {
      const { api, upper } = setup();
      const session = api.startSession({ workoutTemplateId: upper.id });
      await openSession(api, session.id);
      await recordSet("Bench Press");
      await settle();
      scheduled.mockClear();
      // The clock passes the end without a tick.
      jest.setSystemTime(START + 151_000);
      await press(button);
      await settle();
      expect(remaining()).toHaveTextContent(/^Rest over/);
      expect(scheduled).not.toHaveBeenCalled();
      expect(Notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
    },
  );

  // The rest is 150 seconds. Android silently drops a date that has passed by the time it arrives.
  const slivers = [
    { title: "subtracting leaves 0.3 seconds", elapsed: 134.7, press: true },
    { title: "subtracting leaves a millisecond", elapsed: 134.999, press: true },
    { title: "reopened with 0.4 seconds left", elapsed: 149.6, press: false },
  ];
  it.each(slivers)("announces it at once when too little is left to schedule: $title", async ({ elapsed, press: subtract }) => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const view = await openSession(api, session.id);
    await recordSet("Bench Press");
    await settle();
    if (subtract) {
      await advance(elapsed);
      await press("Subtract 15 seconds");
    } else {
      await view.unmount();
      jest.setSystemTime(START + elapsed * 1000);
      await openSession(api, session.id);
    }
    await settle();
    expect(system).toEqual({ pending: null, alerts: 1 });
  });

  const outlasted = [
    {
      title: "a subtraction, held at the permission lookup",
      fn: () => Notifications.getPermissionsAsync,
      before: 130,
      button: "Subtract 15 seconds",
    },
    {
      title: "an addition, held at the permission lookup",
      fn: () => Notifications.getPermissionsAsync,
      before: 149,
      button: "Add 15 seconds",
    },
    { title: "the first set, behind an unanswered permission dialog", fn: () => Notifications.requestPermissionsAsync, before: 0 },
  ];
  it.each(outlasted)("announces a rest that ended before its alert could be set: $title", async ({ fn, before, button }) => {
    jest.mocked(Notifications.requestPermissionsAsync).mockImplementation(async () => ({ granted: true }) as never);
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    if (button) {
      await recordSet("Bench Press");
      await settle();
      await advance(before);
    } else {
      jest.mocked(Notifications.getPermissionsAsync).mockImplementationOnce(async () => ({ granted: false, canAskAgain: true }) as never);
    }
    const release = hold(fn() as never);
    if (button) await press(button);
    else await recordSet("Bench Press");
    await settle();
    jest.setSystemTime(api.getSession(session.id)!.rest!.endsAt + 2000);
    release();
    await settle();
    expect(system).toEqual({ pending: null, alerts: 1 });
  });

  it("schedules, and does not announce yet, with a full second left", async () => {
    await scheduleRestEnd(START + 1000);
    expect(system).toEqual({ pending: START + 1000, alerts: 0 });
    await scheduleRestEnd(START + 999);
    expect(system).toEqual({ pending: null, alerts: 1 });
  });

  it("is not what Skip does: skipping is silent", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await advance(145);
    await press("Skip rest");
    await settle();
    expect(system).toEqual({ pending: null, alerts: 0 });
  });

  it("is not what a zero-length rest does: it is silent", async () => {
    const { api, upper } = setup();
    api.setDefaultRestSeconds(0);
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.addSessionExercise(session.id, "Curl");
    await openSession(api, session.id);
    await recordSet("Curl");
    await recordSet("Bench Press");
    await tapLog("Curl");
    await settle();
    expect(screen.queryByTestId("rest-timer")).toBeNull();
    expect(system).toEqual({ pending: null, alerts: 0 });
  });
});

describe("the newest Rest Timer action wins over a slower older one", () => {
  type Context = ReturnType<typeof setup> & { sessionId: string; view: Awaited<ReturnType<typeof openSession>> };
  const reopen = async (c: Context) => {
    await c.view.unmount();
    c.view = await openSession(c.api, c.sessionId);
  };
  /** Moves the clock to 5 seconds before the stored end, without a tick. */
  const nearlyOver = (c: Context) => jest.setSystemTime(c.api.getSession(c.sessionId)!.rest!.endsAt - 5000);

  const older: { title: string; prepare: (c: Context) => Promise<unknown>; act: (c: Context) => Promise<unknown> }[] = [
    { title: "a set recorded", prepare: async () => undefined, act: () => recordSet("Bench Press") },
    { title: "adding", prepare: () => recordSet("Bench Press"), act: () => press("Add 15 seconds") },
    { title: "subtracting", prepare: () => recordSet("Bench Press"), act: () => press("Subtract 15 seconds") },
    { title: "resuming", prepare: () => recordSet("Bench Press"), act: reopen },
    {
      title: "subtracting to the end",
      prepare: async (c) => {
        await recordSet("Bench Press");
        nearlyOver(c);
      },
      act: () => press("Subtract 15 seconds"),
    },
  ];
  const newer: { title: string; needsRunning?: boolean; alerts?: number; act: (c: Context) => Promise<unknown> }[] = [
    { title: "adding", needsRunning: true, act: () => press("Add 15 seconds") },
    { title: "subtracting", needsRunning: true, act: () => press("Subtract 15 seconds") },
    { title: "a later set", act: () => recordSet("Fly") },
    {
      title: "Skip rest",
      // Once the rest is over, the same button closes it.
      act: () => fireEvent.press(screen.getByRole("button", { name: /^(Skip rest|Close the Rest Timer)$/ })),
    },
    { title: "Finish Session", act: () => press("Finish Session") },
    {
      title: "Discard Session",
      act: async (c) => {
        await c.view.unmount();
        await render(
          <AppDataProvider api={c.api}>
            <TrainScreen />
          </AppDataProvider>,
        );
        await press("Discard Upper A");
        await press("Discard Session Upper A");
      },
    },
    { title: "a zero-length rest", act: () => recordSet("Curl") },
    {
      title: "subtracting to the end",
      needsRunning: true,
      alerts: 1,
      act: async (c) => {
        nearlyOver(c);
        await press("Subtract 15 seconds");
      },
    },
    { title: "resuming", act: reopen },
  ];
  // "subtracting to the end" leaves no running rest, so it has nothing for a later adjustment to act on.
  const pairs = older.flatMap((first) =>
    newer
      .filter((later) => !(first.title === "subtracting to the end" && later.needsRunning))
      .map((later) => ({ first, later, title: `${first.title}, then ${later.title}` })),
  );
  const gates = [
    { at: "the permission lookup", fn: () => Notifications.getPermissionsAsync },
    { at: "the system call", fn: () => Notifications.scheduleNotificationAsync },
  ];

  describe.each(gates)("held at $at", ({ fn }) => {
    it.each(pairs)("$title", async ({ first, later }) => {
      const { api, upper } = setup();
      api.setDefaultRestSeconds(0);
      const session = api.startSession({ workoutTemplateId: upper.id });
      api.addSessionExercise(session.id, "Curl");
      const context: Context = { api, upper, sessionId: session.id, view: await openSession(api, session.id) };
      await first.prepare(context);
      await settle();
      system.alerts = 0;
      const release = hold(fn() as never);
      await first.act(context);
      await settle();
      await later.act(context);
      await settle();
      release();
      await settle();

      const stored = api.getSession(session.id)?.rest?.endsAt ?? null;
      expect(system.pending).toBe(stored !== null && stored > Date.now() ? stored : null);
      // An older completion is announced if it was already handed to the system, or if the newer action leaves
      // the notification alone (reopening a finished rest does); a newer completion always is.
      const olderDelivered =
        first.title === "subtracting to the end" && (fn() === Notifications.scheduleNotificationAsync || later.title === "resuming");
      expect(system.alerts).toBe((later.alerts ?? 0) + (olderDelivered ? 1 : 0));
    });
  });

  const updates = [
    { title: "schedule", run: (at: number) => scheduleRestEnd(at), pending: true, alerts: 0 },
    { title: "alert", run: () => alertRestOver(), pending: false, alerts: 1 },
    { title: "cancel", run: () => cancelRestEnd(), pending: false, alerts: 0 },
  ];
  const calls = [
    { at: "the permission lookup", fn: () => Notifications.getPermissionsAsync, of: ["schedule", "alert"] },
    { at: "the permission request", fn: () => Notifications.requestPermissionsAsync, of: ["schedule", "alert"] },
    { at: "scheduling", fn: () => Notifications.scheduleNotificationAsync, of: ["schedule", "alert"] },
    { at: "cancelling", fn: () => Notifications.cancelScheduledNotificationAsync, of: ["alert", "cancel"] },
    { at: "dismissing", fn: () => Notifications.dismissNotificationAsync, of: ["cancel"] },
  ];
  const interleavings = calls.flatMap(({ at, fn, of }) =>
    updates.filter((u) => of.includes(u.title)).flatMap((first) => updates.map((later) => ({ at, fn, first, later }))),
  );

  it.each(interleavings)("$first.title held at $at, then $later.title", async ({ at, fn, first, later }) => {
    if (at === "the permission request") {
      jest.mocked(Notifications.getPermissionsAsync).mockImplementationOnce(async () => ({ granted: false, canAskAgain: true }) as never);
    }
    jest.mocked(Notifications.requestPermissionsAsync).mockImplementation(async () => ({ granted: true }) as never);
    jest.mocked(Notifications.dismissNotificationAsync).mockImplementation(async () => undefined);
    const release = hold(fn() as never);
    const slow = first.run(START + 60_000);
    await settle();
    const fast = later.run(START + 90_000);
    await settle();
    release();
    await Promise.all([slow, fast]);
    expect(system.pending).toBe(later.pending ? START + 90_000 : null);
  });
});

describe("the notification updates after something goes wrong", () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it("carry on after a failed system call", async () => {
    scheduled.mockImplementationOnce(async () => {
      throw new Error("no");
    });
    await scheduleRestEnd(START + 60_000);
    await scheduleRestEnd(START + 90_000);
    expect(system.pending).toBe(START + 90_000);
  });

  it("still replace the older deadline when the permission cannot be read", async () => {
    await scheduleRestEnd(START + 60_000);
    jest.mocked(Notifications.getPermissionsAsync).mockImplementationOnce(async () => {
      throw new Error("no");
    });
    await scheduleRestEnd(START + 90_000);
    expect(system.pending).toBe(START + 90_000);
  });

  it("do not make Skip wait for an unanswered permission dialog", async () => {
    await scheduleRestEnd(START + 60_000);
    const answer = hold(Notifications.getPermissionsAsync as never);
    const slow = scheduleRestEnd(START + 90_000);
    await cancelRestEnd();
    expect(system.pending).toBeNull();
    answer();
    await slow;
    expect(system.pending).toBeNull();
  });
});

describe("Rest Timer controls on a narrow screen", () => {
  /**
   * The Rest Timer's row: whether it is one line that holds the countdown and the controls alone, which keeps every control
   * on a narrow screen without wrapping, and what is in it. Each control is then checked where it is drawn in the footer:
   * a fixed 56 dp wide, in the bottom third of the shortest screen (568 dp, over a 48 dp inset), on every width and text
   * size. footerLayout throws on a row that wraps or holds uneven shares.
   */
  const controls = () => {
    const row = screen.getByTestId("rest-timer-controls");
    const classes: string[] = row.props.className.split(" ");
    const buttons = within(row).getAllByRole("button");
    const names = buttons.map((b) => String(b.props.accessibilityLabel));
    for (const name of names) {
      for (const width of [320, 360, 412]) {
        for (const fontScale of [1, 1.3, 1.6, 2]) {
          const bounds = footerLayout(name, { width, fontScale });
          expect(bounds.width).toBe(56);
          expect(bounds.height).toBe(52);
          expect(bounds.topAboveBottom + 48).toBeLessThanOrEqual(568 / 3);
        }
      }
    }
    return {
      oneLine: classes.includes("flex-row") && !classes.includes("flex-wrap"),
      // The countdown and the controls, nothing else.
      // internals-ok: no query says "nothing else in the row"; any other child would make this count wrong.
      alone: row.children.length === buttons.length + 1,
      countdownInside: within(row).queryByTestId("rest-timer") !== null,
      buttons: names,
    };
  };
  const shared = (...buttons: string[]) => ({ oneLine: true, alone: true, countdownInside: true, buttons });
  const running = ["Subtract 15 seconds", "Add 15 seconds", "Skip rest"];

  it("share one line during a prescribed rest, a resumed one and once it is over", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const first = await openSession(api, session.id);
    await recordSet("Bench Press");
    expect(controls()).toEqual(shared(...running));
    await first.unmount();
    await openSession(api, session.id);
    expect(controls()).toEqual(shared(...running));
    await advance(150);
    expect(controls()).toEqual(shared("Close the Rest Timer"));
  });

  it("share one line during a freestyle rest", async () => {
    const { api } = setup();
    const session = api.startSession();
    api.addSessionExercise(session.id, "Curl");
    await openSession(api, session.id);
    await recordSet("Curl");
    expect(controls()).toEqual(shared(...running));
  });

  it("wrap for the default rest setting, at large font sizes", async () => {
    const { api } = setup();
    await render(
      <AppDataProvider api={api}>
        <SettingsScreen />
      </AppDataProvider>,
    );
    expect(screen.getByTestId("default-rest-controls").props.className.split(" ")).toEqual(
      expect.arrayContaining(["flex-row", "flex-wrap"]),
    );
  });
});
