import { act, renderHook } from "@testing-library/react-native";
import * as Notifications from "expo-notifications";
import type { ReactNode } from "react";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { useRestTimer } from "../src/components/session/useRestTimer";
import { createAppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { kg } from "../src/domain/units";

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

const START = new Date("2026-03-02T10:00:00Z").getTime();
const curl: BundledExercise = {
  id: "Curl",
  name: "Curl",
  equipment: "dumbbell",
  level: null,
  category: "strength",
  primaryMuscles: ["biceps"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "isolation",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
};

/** A freestyle Session with one Exercise, which rests the default 90 seconds. */
const setup = () => {
  const api = createAppDataApi(openTestDatabase(), [curl]);
  api.setDefaultRestSeconds(90);
  const { id } = api.startSession();
  api.addSessionExercise(id, "Curl");
  const exercises = api.getSession(id)!.exercises;
  const mount = () =>
    renderHook(() => useRestTimer(id), {
      wrapper: ({ children }: { children: ReactNode }) => <AppDataProvider api={api}>{children}</AppDataProvider>,
    });
  const logged = () => api.recordSetLog(exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(20), rir: null });
  const storedEnd = () => api.getSession(id)!.rest?.endsAt ?? null;
  return { api, id, exercises, mount, storedEnd, logged };
};

const advance = (seconds: number) => act(() => jest.advanceTimersByTime(seconds * 1000));
/** Lets the notification calls started so far run as far as they can. */
const settle = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
const scheduled = jest.mocked(Notifications.scheduleNotificationAsync);
const cancelled = jest.mocked(Notifications.cancelScheduledNotificationAsync);
const scheduledFor = (date: number) => expect.objectContaining({ trigger: expect.objectContaining({ date }) });

beforeEach(() => {
  // Only the clock and intervals are faked; the test renderer needs real timeouts to settle.
  jest.useFakeTimers({
    now: START,
    doNotFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate", "nextTick", "queueMicrotask"],
  });
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

describe("useRestTimer", () => {
  it("starts a rest after a Set Log, stores its end, schedules the alert and ticks until it is over", async () => {
    const { exercises, mount, storedEnd, logged } = setup();
    const { result } = await mount();
    expect(result.current.timer).toEqual({ status: "idle" });

    await act(() => result.current.afterSet(exercises[0], exercises, logged(), null));
    await settle();
    expect(result.current.timer).toEqual({ status: "running", startedAt: START, endsAt: START + 90_000, reason: null });
    expect(storedEnd()).toBe(START + 90_000);
    expect(scheduled).toHaveBeenLastCalledWith(scheduledFor(START + 90_000));

    await advance(30);
    expect(result.current.timer.status).toBe("running");
    await advance(60);
    expect(result.current.timer).toEqual({ status: "done", startedAt: START, endsAt: START + 90_000, reason: null });
  });

  it("adjusts a running rest, moving its stored end and its alert", async () => {
    const { exercises, mount, storedEnd, logged } = setup();
    const { result } = await mount();
    await act(() => result.current.afterSet(exercises[0], exercises, logged(), null));

    await act(() => result.current.adjust(15));
    await settle();
    expect(result.current.timer).toEqual({ status: "running", startedAt: START, endsAt: START + 105_000, reason: null });
    expect(storedEnd()).toBe(START + 105_000);
    expect(scheduled).toHaveBeenLastCalledWith(scheduledFor(START + 105_000));
  });

  it("skips the rest, forgetting its end and cancelling the alert", async () => {
    const { exercises, mount, storedEnd, logged } = setup();
    const { result } = await mount();
    await act(() => result.current.afterSet(exercises[0], exercises, logged(), null));
    await settle();

    await act(() => result.current.skip());
    await settle();
    expect(result.current.timer).toEqual({ status: "idle" });
    expect(storedEnd()).toBeNull();
    expect(cancelled).toHaveBeenCalledWith("rest-timer");
  });

  it("resumes a rest still running when it mounts, scheduling its alert again", async () => {
    const { api, id, mount } = setup();
    api.setRest(id, { startedAt: START - 50_000, endsAt: START + 40_000, reason: null });
    const { result } = await mount();
    await settle();
    expect(result.current.timer).toEqual({ status: "running", startedAt: START - 50_000, endsAt: START + 40_000, reason: null });
    expect(scheduled).toHaveBeenCalledTimes(1);
    expect(scheduled).toHaveBeenLastCalledWith(scheduledFor(START + 40_000));

    await advance(40);
    expect(result.current.timer).toEqual({ status: "done", startedAt: START - 50_000, endsAt: START + 40_000, reason: null });
  });

  it("cancels only the alert of a finished Session, leaving the countdown as it shows", async () => {
    const { exercises, mount, logged } = setup();
    const { result } = await mount();
    await act(() => result.current.afterSet(exercises[0], exercises, logged(), null));
    await settle();

    await act(() => result.current.cancelAlert());
    await settle();
    expect(cancelled).toHaveBeenCalledWith("rest-timer");
    expect(result.current.timer).toEqual({ status: "running", startedAt: START, endsAt: START + 90_000, reason: null });
  });
});
