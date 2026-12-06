import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Notifications from "expo-notifications";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { SessionScreen } from "../src/components/SessionScreen";
import { SettingsScreen } from "../src/components/SettingsScreen";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";

jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useRouter: () => ({ push: jest.fn(), dismissTo: jest.fn() }),
}));
jest.mock("expo-notifications", () => ({
  AndroidImportance: { MAX: 5 },
  SchedulableTriggerInputTypes: { DATE: "date" },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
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

/** Home dumbbells; a Hypertrophy Program whose Upper A has Bench Press and Fly, each resting 2:30. */
const setup = () => {
  const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press"), exercise("Fly")]);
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
  await fireEvent.changeText(screen.getByLabelText(`Load (kg) ${name}`), "40");
  await fireEvent.changeText(screen.getByLabelText(`Reps ${name}`), "8");
  await press(`Record set ${name}`);
};
const advance = (seconds: number) => act(() => jest.advanceTimersByTime(seconds * 1000));
const remaining = () => screen.getByTestId("rest-timer");
const scheduled = jest.mocked(Notifications.scheduleNotificationAsync);

beforeEach(() => {
  // Only the clock and intervals are faked; the test renderer needs real timeouts to settle.
  jest.useFakeTimers({
    now: START,
    doNotFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate", "nextTick", "queueMicrotask"],
  });
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

describe("Rest Timer on the Session screen", () => {
  it("starts with the prescribed rest when a set is recorded, and counts down", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    expect(screen.queryByTestId("rest-timer")).toBeNull();

    await recordSet("Bench Press");
    expect(remaining()).toHaveTextContent("Rest 2:30");
    await advance(30);
    expect(remaining()).toHaveTextContent("Rest 2:00");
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
    expect(remaining()).toHaveTextContent("Rest 2:45");
    expect(scheduled).toHaveBeenLastCalledWith(expect.objectContaining({ trigger: expect.objectContaining({ date: START + 165_000 }) }));
    await press("Subtract 15 seconds");
    await press("Subtract 15 seconds");
    expect(remaining()).toHaveTextContent("Rest 2:15");
    expect(scheduled).toHaveBeenLastCalledWith(expect.objectContaining({ trigger: expect.objectContaining({ date: START + 135_000 }) }));
  });

  it("never subtracts below zero: it finishes the rest instead", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await advance(145);
    await press("Subtract 15 seconds");
    expect(remaining()).toHaveTextContent("Rest over");
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith("rest-timer");
  });

  it("shows the rest over once the time has passed", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await advance(150);
    expect(remaining()).toHaveTextContent("Rest over");
  });

  it("skips the rest, cancelling the notification", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await press("Skip rest");
    expect(screen.queryByTestId("rest-timer")).toBeNull();
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith("rest-timer");
    expect(api.getSession(session.id)?.restEndsAt).toBeNull();
  });

  it("restarts the rest from a later set", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await advance(100);
    await press("Record set Bench Press");
    expect(remaining()).toHaveTextContent("Rest 2:30");
  });

  it("shows the correct remaining time when the app is reopened mid-rest", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const first = await openSession(api, session.id);
    await recordSet("Bench Press");
    await first.unmount();

    jest.setSystemTime(START + 60_000);
    await openSession(api, session.id);
    expect(remaining()).toHaveTextContent("Rest 1:30");
    await advance(30);
    expect(remaining()).toHaveTextContent("Rest 1:00");
  });

  it("reopens to a finished rest when the time passed while the app was closed", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const first = await openSession(api, session.id);
    await recordSet("Bench Press");
    await first.unmount();
    jest.setSystemTime(START + 600_000);
    await openSession(api, session.id);
    expect(remaining()).toHaveTextContent("Rest over");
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
    expect(remaining()).toHaveTextContent("Rest 2:30");
  });

  it("uses the default rest from settings for a freestyle Exercise", async () => {
    const { api } = setup();
    api.setDefaultRestSeconds(45);
    const session = api.startSession();
    api.addSessionExercise(session.id, "Fly");
    await openSession(api, session.id);
    await recordSet("Fly");
    expect(remaining()).toHaveTextContent("Rest 0:45");
  });

  it("clears the rest when the Session is finished", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await recordSet("Bench Press");
    await press("Finish Session");
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith("rest-timer");
    expect(api.getSession(session.id)?.restEndsAt).toBeNull();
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
});
