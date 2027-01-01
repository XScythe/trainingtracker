import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AppState, PermissionsAndroid, Platform, type AppStateStatus } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import appConfig from "../app.json";
import type { SessionNotificationAction, SessionNotificationState } from "../modules/session-notification";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { LiveSession } from "../src/components/session/LiveSession";
import { liveSessionOf } from "../src/components/session/liveSessionModule";
import { startSessionNotifier } from "../src/components/session/sessionNotifier";
import { sessionStoreOf } from "../src/components/session/sessionStore";
import { SettingsScreen } from "../src/components/SettingsScreen";
import { SessionScreen } from "../src/components/SessionScreen";
import { TrainScreen } from "../src/components/TrainScreen";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";
import { expectSetLogs, finishSession, nextSet, tapLog } from "./support/set-table";

jest.mock("expo-router", () => ({
  Link: () => null,
  useFocusEffect: () => undefined,
  useNavigation: () => ({ isFocused: () => true }),
  useRouter: () => ({ push: jest.fn(), dismissTo: jest.fn(), replace: jest.fn() }),
  useSegments: () => [],
  useGlobalSearchParams: () => ({}),
}));
/** Android's side: what it shows, the actions waiting to be taken, and whether it lets the app set exact alarms. */
const mockSystem = {
  shown: null as SessionNotificationState | null,
  shows: 0,
  waiting: [] as SessionNotificationAction[],
  listeners: new Set<() => void>(),
  exact: true,
  settingsOpened: 0,
};
jest.mock("../modules/session-notification", () => ({
  __esModule: true,
  default: {
    show: (state: SessionNotificationState) => {
      mockSystem.shown = state;
      mockSystem.shows += 1;
    },
    clear: () => {
      mockSystem.shown = null;
      mockSystem.waiting = [];
    },
    takeActions: () => mockSystem.waiting.splice(0),
    canScheduleExactAlarms: () => mockSystem.exact,
    openExactAlarmSettings: () => {
      mockSystem.settingsOpened += 1;
    },
    addListener: (_: "actions", listener: () => void) => {
      mockSystem.listeners.add(listener);
      return { remove: () => mockSystem.listeners.delete(listener) };
    },
  },
}));
jest.setTimeout(60000);

const START = new Date("2026-03-02T10:00:00Z").getTime();
const exercise = (name: string, changes: Partial<BundledExercise> = {}): BundledExercise => ({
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
  loadType: "external",
  unilateral: false,
  cues: [],
  ...changes,
});

/** Upper A with Bench Press and Fly, three sets each, resting 2m 30s; last time Bench Press did 60 kg × 8. */
const setup = () => {
  const db = openTestDatabase();
  const startApp = () =>
    createAppDataApi(db, [
      exercise("Bench Press"),
      exercise("Fly"),
      exercise("Curl"),
      exercise("Rowing", { movementPattern: "cardio", loadType: "distance" }),
    ]);
  const api = startApp();
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("home-dumbbells"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  api.addExerciseSlot(upper.id, "Bench_Press");
  api.addExerciseSlot(upper.id, "Fly");
  jest.setSystemTime(START - 2 * 86_400_000);
  const before = api.startSession({ workoutTemplateId: upper.id });
  api.recordSetLog(before.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
  api.finishSession(before.id);
  jest.setSystemTime(START);
  /** `startApp` is the app started anew over the same data, with nothing left in memory. */
  return { api, upper, startApp };
};

let stops: (() => void)[] = [];
/** Starts the app over `api`, without a screen. */
const launch = (api: AppDataApi) => {
  const stop = startSessionNotifier(api);
  stops.push(stop);
  return stop;
};
const openSession = (api: AppDataApi, sessionId: string) =>
  render(
    <AppDataProvider api={api}>
      <SessionScreen sessionId={sessionId} />
    </AppDataProvider>,
  );
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const type = async (field: string, name: string, text: string) =>
  fireEvent.changeText(screen.getByLabelText(`${field} ${await nextSet(name)}`), text);
/** The user does `action` in the notification, with the app's JavaScript running. */
const tap = (action: SessionNotificationAction) =>
  act(() => {
    mockSystem.waiting.push(action);
    for (const listener of mockSystem.listeners) listener();
  });
const logAction = (at = Date.now(), reps = mockSystem.shown!.next!.reps): SessionNotificationAction => ({
  kind: "log",
  token: mockSystem.shown!.next!.token,
  reps,
  at,
});
const typingSettles = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));
/** Sets logged of the Session's first Exercise. */
const logged = (api: AppDataApi) => api.getUnfinishedSession()!.exercises[0].setLogs;

beforeEach(() => {
  // Only the clock and intervals are faked; the test renderer needs real timeouts to settle.
  jest.useFakeTimers({
    now: START,
    doNotFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate", "nextTick", "queueMicrotask"],
  });
  Object.assign(mockSystem, { shown: null, shows: 0, waiting: [], exact: true, settingsOpened: 0 });
});
afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
  jest.useRealTimers();
});

describe("what the Session's notification says", () => {
  it("is nothing without a live Session", () => {
    launch(setup().api);
    expect(mockSystem.shown).toBeNull();
  });

  it("is the Session and the set to do, with what it was last time, as soon as it starts", async () => {
    const { api, upper } = setup();
    launch(api);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    // The mocked router never focuses a screen, which is what says that a Session is there.
    await type("Load (kg)", "Bench Press", "62.5");
    await typingSettles();
    expect(mockSystem.shown).toMatchObject({
      title: "Upper A",
      startedAt: START,
      loggedAt: null,
      rest: null,
      restNote: null,
      next: {
        exercise: "Bench Press",
        position: "Set 1 of 3",
        load: "62.5 kg",
        reps: 8,
        previous: "Last time 60 × 8",
        restSeconds: 150,
        restNote: null,
        canLog: true,
      },
      alert: { vibrate: true, sound: true, warningSeconds: 10 },
    });
  });

  it("says that a Session was all cardio, without a set to do", async () => {
    const { api } = setup();
    const { id } = api.startSession();
    api.addCardioLog(id, { exerciseId: "Rowing", durationSeconds: 1200, distanceKm: null, intensity: "easy" });
    launch(api);
    await openSession(api, id);
    expect(mockSystem.shown).toMatchObject({ loggedAt: START, next: null, done: "Cardio logged" });
  });

  it("gives the set to do the rest it takes as it reads, which Android starts without the app", async () => {
    const { api, upper } = setup();
    launch(api);
    await openSession(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await type("Reps", "Bench Press", "6");
    await typingSettles();
    // Last time had 8, and the prescribed 2m 30s grows by a quarter.
    expect(mockSystem.shown!.next).toMatchObject({ reps: 6, restSeconds: 195, restNote: "Longer rest: fewer reps than last time" });
  });

  it("is the rest, why it is longer, and the next set once one is logged", async () => {
    const { api, upper } = setup();
    launch(api);
    await openSession(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await type("Reps", "Bench Press", "6");
    await tapLog("Bench Press");
    expect(mockSystem.shown).toMatchObject({
      loggedAt: START,
      rest: { startedAt: START, endsAt: api.getUnfinishedSession()!.rest!.endsAt, pausedAt: null },
      restNote: expect.stringMatching(/^Longer rest: /),
      next: { exercise: "Bench Press", position: "Set 2 of 3" },
    });
    expect(mockSystem.shown!.rest!.endsAt).toBeGreaterThan(START + 150_000);
  });

  it("says when the set to do is probably done, counted from its clock, and not before the first set", async () => {
    const { api, upper } = setup();
    const { id } = api.startSession({ workoutTemplateId: upper.id });
    launch(api);
    await openSession(api, id);
    // Twice what 8 to 10 reps take is less than 90 s. The first set has no clock.
    expect(mockSystem.shown!.next).toMatchObject({ doneAfterSeconds: 90, countsFrom: null });
    await tapLog("Bench Press");
    // Counted from the end of the rest, which the notification knows.
    expect(mockSystem.shown!.next).toMatchObject({ doneAfterSeconds: 90, countsFrom: 0 });
    jest.setSystemTime(START + 20_000);
    await act(() => liveSessionOf(api, id).endRest(Date.now()));
    expect(mockSystem.shown!.next).toMatchObject({ countsFrom: START + 20_000 });
    // Another Exercise is counted from when it is turned to.
    jest.setSystemTime(START + 200_000);
    const [, fly] = api.getSession(id)!.exercises;
    await act(() => liveSessionOf(api, id).turnTo(fly.id));
    await typingSettles();
    expect(mockSystem.shown!.next).toMatchObject({ exercise: "Fly", countsFrom: START + 200_000 });
  });

  /** An Exercise without a Set Prescription, its first set of `reps` logged and the second under way from 30 s on. */
  const unprescribed = async (reps: string) => {
    const { api } = setup();
    const { id } = api.startSession();
    launch(api);
    await openSession(api, id);
    await act(() => liveSessionOf(api, id).addExercise("Curl", { go: true }));
    await type("Load (kg)", "Curl", "10");
    await type("Reps", "Curl", reps);
    await tapLog("Curl");
    jest.setSystemTime(START + 30_000);
    await act(() => liveSessionOf(api, id).endRest(Date.now()));
    await typingSettles();
  };
  const stepped = (reps: number, after: number): SessionNotificationAction => ({
    kind: "amount",
    token: mockSystem.shown!.next!.token,
    reps,
    at: START + 30_000 + after * 1000,
  });

  it("gives the notification what it takes to ask later or sooner as the reps are stepped there", async () => {
    await unprescribed("11");
    expect(mockSystem.shown!.next).toMatchObject({ doneAfterSeconds: 90, donePerRepSeconds: 8, doneAtLeastSeconds: 90 });
  });

  it("does not say how reps change it where a Set Prescription decides", async () => {
    const { api, upper } = setup();
    launch(api);
    await openSession(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await type("Reps", "Bench Press", "9");
    await typingSettles();
    expect(mockSystem.shown!.next).toMatchObject({ donePerRepSeconds: 0 });
  });

  it.each([
    // Stepped before it was due, and heard of by the app only after it would have been.
    ["11", [[12, 50]], 92, 96],
    ["12", [[11, 50]], 92, 90],
    // Stepped after it asked: it goes on asking.
    ["11", [[12, 91]], 92, 90],
    // Two steps at once, one before and one after.
    [
      "11",
      [
        [12, 50],
        [13, 100],
      ],
      101,
      96,
    ],
  ] as const)("judges a set of %s reps stepped to %j in the notification as of each tap", async (reps, steps, heard, seconds) => {
    await unprescribed(reps);
    const actions = steps.map(([to, after]) => stepped(to, after));
    jest.setSystemTime(START + 30_000 + heard * 1000);
    await act(() => {
      mockSystem.waiting.push(...actions);
      for (const listener of mockSystem.listeners) listener();
    });
    await typingSettles();
    expect(mockSystem.shown!.next).toMatchObject({ reps: steps.at(-1)![0], doneAfterSeconds: seconds });
  });

  it("follows the rest as it is paused, runs on and is ended in the app", async () => {
    const { api, upper } = setup();
    launch(api);
    const { id } = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, id);
    await tapLog("Bench Press");
    const { endsAt } = mockSystem.shown!.rest!;
    await act(() => liveSessionOf(api, id).pauseOrResumeRest(START + 10_000));
    expect(mockSystem.shown!.rest).toEqual({ startedAt: START, endsAt, pausedAt: START + 10_000 });
    await act(() => liveSessionOf(api, id).pauseOrResumeRest(START + 40_000));
    expect(mockSystem.shown!.rest).toEqual({ startedAt: START, endsAt: endsAt + 30_000, pausedAt: null });
    await act(() => liveSessionOf(api, id).endRest(Date.now()));
    expect(mockSystem.shown!.rest).toBeNull();
  });

  it("leaves a rest that is over as it is when it is asked to pause", () => {
    const { api, upper } = setup();
    const { id } = api.startSession({ workoutTemplateId: upper.id });
    launch(api);
    const over = { startedAt: START - 60_000, endsAt: START, reason: null };
    api.setRest(id, over);
    liveSessionOf(api, id).pauseOrResumeRest(START + 1000);
    expect(api.getSession(id)!.rest).toEqual(over);
  });

  it("cannot log a set whose load is not known yet", async () => {
    const { api } = setup();
    launch(api);
    const session = api.startSession();
    api.addSessionExercise(session.id, "Curl");
    await openSession(api, session.id);
    await type("Reps", "Curl", "8");
    await typingSettles();
    expect(mockSystem.shown!.next).toMatchObject({ exercise: "Curl", canLog: false, load: null, reps: null });
  });

  it("rests nothing after a set of a Superset that is not its last", async () => {
    const { api, upper } = setup();
    api.groupSuperset(
      upper.id,
      api.listExerciseSlots(upper.id).map((s) => s.id),
    );
    api.startSession({ workoutTemplateId: upper.id });
    launch(api);
    expect(mockSystem.shown!.next).toMatchObject({ exercise: "Bench Press", restSeconds: 0 });
  });

  it("starts the same rest after a set logged there as in the app, once a Superset's last Exercise is done", async () => {
    const { api, upper } = setup();
    api.groupSuperset(
      upper.id,
      api.listExerciseSlots(upper.id).map((s) => s.id),
    );
    const { id, exercises } = api.startSession({ workoutTemplateId: upper.id });
    // The last Exercise of the Superset has nothing left to do, so a set of the first is a round of its own.
    for (let i = 1; i < exercises.length; i++) api.skipSessionExercise(exercises[i].id);
    api.unskipSessionExercise(exercises[1].id);
    for (let i = 0; i < exercises[1].prescription!.sets; i++)
      api.recordSetLog(exercises[1].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null }, START + i);
    launch(api);
    const due = mockSystem.shown!.next!.restSeconds;
    expect(due).toBeGreaterThan(0);
    await tap(logAction());
    const { rest } = api.getSession(id)!;
    expect((rest!.endsAt - rest!.startedAt) / 1000).toBe(due);
  });

  it("offers one more set of an Exercise nobody planned, in the rest after as many as last time and after it", async () => {
    const { api } = setup();
    const { id } = api.startSession();
    liveSessionOf(api, id).addExercise("Bench_Press", { go: true });
    launch(api);
    await tap(logAction());
    expect(mockSystem.shown).toMatchObject({
      rest: { pausedAt: null },
      next: { exercise: "Bench Press", position: "Set 2", canLog: true },
    });
    await tap({ kind: "rest", rest: null, at: Date.now() });
    expect(mockSystem.shown).toMatchObject({ rest: null, next: { position: "Set 2" } });
    await tap(logAction(Date.now() + 1));
    expect(logged(api)).toHaveLength(2);
  });

  it("has no vibration and no sound once they are switched off in Settings", async () => {
    const { api, upper } = setup();
    api.startSession({ workoutTemplateId: upper.id });
    launch(api);
    await render(
      <AppDataProvider api={api}>
        <SettingsScreen />
      </AppDataProvider>,
    );
    await fireEvent.press(screen.getByRole("switch", { name: "Vibrate at the end of a rest" }));
    expect(mockSystem.shown!.alert).toEqual({ vibrate: false, sound: true, warningSeconds: 0 });
    await fireEvent.press(screen.getByRole("switch", { name: "Play a sound at the end of a rest" }));
    expect(mockSystem.shown!.alert).toEqual({ vibrate: false, sound: false, warningSeconds: 0 });
  });

  it("goes away when the Session is finished, and when it is discarded", async () => {
    const { api, upper } = setup();
    launch(api);
    const first = await openSession(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await tapLog("Bench Press");
    expect(mockSystem.shown).not.toBeNull();
    await finishSession();
    expect(mockSystem.shown).toBeNull();
    await first.unmount();

    const second = await openSession(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await tapLog("Bench Press");
    expect(mockSystem.shown).not.toBeNull();
    await second.unmount();
    await render(
      <AppDataProvider api={api}>
        <TrainScreen />
      </AppDataProvider>,
    );
    await press("Discard Upper A");
    await press("Discard Session Upper A");
    expect(mockSystem.shown).toBeNull();
  });

  it("is shown again on return to the app, which the system may have dropped it since", async () => {
    // oxlint-disable-next-line typescript/unbound-method
    const listen = jest.mocked(AppState.addEventListener);
    listen.mockClear();
    const { api, upper } = setup();
    api.startSession({ workoutTemplateId: upper.id });
    launch(api);
    const { shows } = mockSystem;
    for (const [, listener] of listen.mock.calls) (listener as (state: AppStateStatus) => void)("active");
    expect(mockSystem.shows).toBe(shows + 1);
  });
});

describe("what is done in the notification", () => {
  it("logs the set as it reads there, starts its rest and moves the screen on", async () => {
    const { api, upper } = setup();
    launch(api);
    await openSession(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await type("Load (kg)", "Bench Press", "65");
    await typingSettles();
    await tap(logAction(START + 5000, 7));
    expect(logged(api)).toMatchObject([{ loadKg: 65, amount: 7, recordedAt: START + 5000 }]);
    expectSetLogs(["1. 65 kg × 7 reps · working"]);
    expect(screen.getByTestId("rest-timer")).toBeTruthy();
    expect(api.getUnfinishedSession()!.rest).toMatchObject({ startedAt: START + 5000 });
    expect(mockSystem.shown!.next).toMatchObject({ position: "Set 2 of 3" });
  });

  it("rests for nothing after the last set, until there is another to do", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const [bench, fly] = session.exercises;
    const set = { setType: "working", measure: "reps", amount: 8, loadKg: kg(20), rir: null } as const;
    for (const { id } of [bench, bench, bench, fly]) api.recordSetLog(id, set);
    launch(api);
    expect(mockSystem.shown!.next).toMatchObject({ position: "Set 2 of 3", last: false });
    await tap(logAction());
    expect(mockSystem.shown).toMatchObject({ next: { position: "Set 3 of 3", last: true }, rest: { startedAt: START } });
    await tap(logAction());
    expect(mockSystem.shown).toMatchObject({ next: null, rest: null });
    api.addSessionExercise(session.id, "Curl");
    sessionStoreOf(api).changedElsewhere();
    expect(mockSystem.shown).toMatchObject({ next: { exercise: "Curl", last: false }, rest: { startedAt: START } });
  });

  it("logs a set once, however often it is tapped", async () => {
    const { api, upper } = setup();
    api.startSession({ workoutTemplateId: upper.id });
    launch(api);
    const action = logAction();
    await tap(action);
    await tap(action);
    expect(logged(api)).toHaveLength(1);
  });

  it("is answered with what the Session is, also when it changes nothing", async () => {
    const { api, upper } = setup();
    api.startSession({ workoutTemplateId: upper.id });
    launch(api);
    const { token } = mockSystem.shown!.next!;
    const stale = JSON.stringify({ ...(JSON.parse(token) as object), logged: 7 });
    const { shows } = mockSystem;
    await tap({ kind: "log", token: stale, reps: 8, at: START });
    expect(mockSystem.shows).toBe(shows + 1);
    expect(mockSystem.shown?.next?.token).toBe(token);
  });
  it("types the reps stepped there into the row", async () => {
    const { api, upper } = setup();
    launch(api);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openSession(api, session.id);
    await type("Load (kg)", "Bench Press", "65");
    await typingSettles();
    await tap({ kind: "amount", token: mockSystem.shown!.next!.token, reps: 11, at: Date.now() });
    expect(screen.getByLabelText("Reps set 1 Bench Press")).toHaveDisplayValue("11");
    expect(mockSystem.shown!.next!.reps).toBe(11);
  });

  it("pauses the rest, lets it run on and ends it", async () => {
    const { api, upper } = setup();
    launch(api);
    await openSession(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await tapLog("Bench Press");
    const rest = { startedAt: START, endsAt: START + 150_000 };
    const paused: SessionNotificationAction = { kind: "rest", rest: { ...rest, pausedAt: START + 30_000 }, at: START + 30_000 };
    await tap(paused);
    // Given again when the process ended before the app had answered.
    await tap(paused);
    expect(api.getUnfinishedSession()!.rest).toEqual({ ...rest, reason: null, pausedAt: START + 30_000 });
    expect(mockSystem.shown!.rest).toEqual({ ...rest, pausedAt: START + 30_000 });
    await tap({ kind: "rest", rest: { ...rest, endsAt: START + 170_000, pausedAt: null }, at: START + 50_000 });
    expect(api.getUnfinishedSession()!.rest).toEqual({ ...rest, endsAt: START + 170_000, reason: null });
    expect(screen.getByTestId("rest-timer")).toBeTruthy();
    await tap({ kind: "rest", rest: null, at: START });
    expect(screen.queryByTestId("rest-timer")).toBeNull();
    expect(api.getUnfinishedSession()!.rest).toBeNull();
    // The set after it is under way, as after Start in the app.
    expect(sessionStoreOf(api).begun()).toBe(START);
  });

  it("is done to the Session when the app starts, if the app was gone: with the load typed before", async () => {
    const { api, upper } = setup();
    const stop = launch(api);
    const view = await openSession(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await type("Load (kg)", "Bench Press", "67.5");
    await typingSettles();
    await view.unmount();
    stop();
    mockSystem.waiting = [
      logAction(START + 1000, 8),
      { kind: "rest", rest: { startedAt: START + 1000, endsAt: START + 151_000, pausedAt: START + 2000 }, at: START + 2000 },
    ];

    jest.setSystemTime(START + 60_000);
    launch(api);
    expect(logged(api)).toMatchObject([{ loadKg: 67.5, amount: 8, recordedAt: START + 1000 }]);
    expect(api.getUnfinishedSession()!.rest).toMatchObject({ startedAt: START + 1000, endsAt: START + 151_000, pausedAt: START + 2000 });
    expect(mockSystem.shown).toMatchObject({ rest: { pausedAt: START + 2000 }, next: { position: "Set 2 of 3" } });
  });

  it("logs a set added by hand when the app starts, though its row went with the app", async () => {
    const { api, upper, startApp } = setup();
    const stop = launch(api);
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.skipSessionExercise(session.exercises[1].id);
    const view = await openSession(api, session.id);
    for (let i = 0; i < 3; i++) await tapLog("Bench Press");
    await press("Add set Bench Press");
    await typingSettles();
    expect(mockSystem.shown?.next?.position).toBe("Set 4 of 4");
    const action = logAction(START + 1000, 12);
    await view.unmount();
    stop();
    mockSystem.waiting = [action];

    launch(startApp());
    expect(logged(api)).toHaveLength(4);
    expect(logged(api)[3]).toMatchObject({ loadKg: 60, amount: 12 });
  });

  it("does not run a rest again that Android has run and announced while the app was gone", async () => {
    const { api, upper } = setup();
    api.startSession({ workoutTemplateId: upper.id });
    launch(api)();
    // Three reps are below the range, for which the app rests longer than the 2m 30s Android ran.
    mockSystem.waiting = [logAction(START, 3)];
    jest.setSystemTime(START + 151_000);
    launch(api);
    expect(logged(api)).toMatchObject([{ amount: 3 }]);
    expect(api.getUnfinishedSession()!.rest).toMatchObject({ endsAt: START + 150_000 });
  });

  it("keeps its button good while the reps are stepped, so that quick taps all count", async () => {
    const { api, upper } = setup();
    api.startSession({ workoutTemplateId: upper.id });
    launch(api);
    const { token, reps } = mockSystem.shown!.next!;
    await tap({ kind: "amount", token, reps: reps! - 1, at: START });
    expect(mockSystem.shown!.next).toMatchObject({ token, reps: reps! - 1 });
    await tap({ kind: "log", token, reps: reps! - 1, at: START });
    expect(logged(api)).toMatchObject([{ amount: reps! - 1 }]);
  });

  it("does nothing to a Session that is over, or to an Exercise skipped since", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    launch(api);
    const action = logAction();
    api.skipSessionExercise(session.exercises[0].id);
    await tap(action);
    expect(logged(api)).toEqual([]);
    api.finishSession(session.id);
    await tap(action);
    await tap({ kind: "rest", rest: { startedAt: START, endsAt: START + 60_000, pausedAt: null }, at: START });
    expect(api.getSession(session.id)!.rest).toBeNull();
  });
});

describe("what was typed", () => {
  it("is still there when the Session is opened again", async () => {
    const { api, upper } = setup();
    const { id } = api.startSession({ workoutTemplateId: upper.id });
    const view = await openSession(api, id);
    await type("Load (kg)", "Bench Press", "71");
    await view.unmount();
    await openSession(api, id);
    expect(screen.getByLabelText("Load (kg) set 1 Bench Press")).toHaveDisplayValue("71");
  });
});

describe("what changes outside the Session screen", () => {
  it("is in the notification at once: the default rest and the unit, in which a load typed before is not read", async () => {
    const { api } = setup();
    const session = api.startSession();
    const bench = api.addSessionExercise(session.id, "Curl");
    api.recordSetLog(bench.id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(50), rir: null });
    launch(api);
    const view = await openSession(api, session.id);
    await type("Load (kg)", "Curl", "60");
    await typingSettles();
    await view.unmount();
    expect(mockSystem.shown?.next).toMatchObject({ load: "60 kg", restSeconds: 90 });
    await render(
      <AppDataProvider api={api}>
        <SettingsScreen />
      </AppDataProvider>,
    );
    await press("Default rest: 1m 30s");
    await fireEvent.press(screen.getByRole("radio", { name: "1m 45s" }));
    expect(mockSystem.shown?.next).toMatchObject({ load: "60 kg", restSeconds: 105 });
    await fireEvent.press(screen.getByRole("radio", { name: "lb" }));
    expect(mockSystem.shown?.next?.load).toBe("110.2 lb");
  });

  it("is in the notification once the app is left, with the last digit typed", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    // oxlint-disable-next-line typescript/unbound-method
    const { calls } = jest.mocked(AppState.addEventListener).mock;
    const before = calls.length;
    launch(api);
    const changed = calls.slice(before).map(([, listener]) => listener as (state: AppStateStatus) => void);
    await openSession(api, session.id);
    await type("Reps", "Bench Press", "6");
    expect(mockSystem.shown?.next?.reps).toBe(8);
    await act(() => {
      for (const listener of changed) listener("background");
    });
    expect(mockSystem.shown?.next?.reps).toBe(6);
  });
});

describe("leave to notify and exact alarms", () => {
  const onAndroid13 = () => {
    jest.replaceProperty(Platform, "OS", "android");
    jest.spyOn(Platform, "Version", "get").mockReturnValue(34);
    return jest.spyOn(PermissionsAndroid, "request").mockResolvedValue("granted");
  };
  afterEach(() => jest.restoreAllMocks());

  it("is asked once, when the first rest starts, and the notification then shown again", async () => {
    const request = onAndroid13();
    const { api, upper } = setup();
    launch(api);
    await openSession(api, api.startSession({ workoutTemplateId: upper.id }).id);
    expect(request).not.toHaveBeenCalled();
    await tapLog("Bench Press");
    await typingSettles();
    expect(request).toHaveBeenCalledTimes(1);
    expect(mockSystem.shows).toBe(2);
    await tapLog("Bench Press");
    await typingSettles();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("are declared for Android 12 (SCHEDULE_EXACT_ALARM) and 13 up (USE_EXACT_ALARM)", () => {
    expect(appConfig.expo.android).toMatchObject({
      permissions: expect.arrayContaining(["android.permission.SCHEDULE_EXACT_ALARM", "android.permission.USE_EXACT_ALARM"]),
    });
  });

  it("when withheld, are warned of during a rest alone, with the system setting, until they are allowed", async () => {
    // oxlint-disable-next-line typescript/unbound-method
    const listen = jest.mocked(AppState.addEventListener);
    listen.mockClear();
    mockSystem.exact = false;
    const { api, upper } = setup();
    await openSession(api, api.startSession({ workoutTemplateId: upper.id }).id);
    const notice = () => screen.queryByText(/alert may be late/);
    expect(notice()).toBeNull();
    await tapLog("Bench Press");
    expect(notice()).toBeTruthy();
    await press("Allow exact alarms");
    expect(mockSystem.settingsOpened).toBe(1);
    mockSystem.exact = true;
    await act(async () => {
      for (const [, listener] of listen.mock.calls) (listener as (state: AppStateStatus) => void)("active");
    });
    expect(notice()).toBeNull();
  });
});

describe("the numbers of a set still to log", () => {
  it("are last time's on the set screen, in the rest's next set, in the notification and in the set table", async () => {
    const { api, upper } = setup();
    jest.setSystemTime(START - 86_400_000);
    const before = api.startSession({ workoutTemplateId: upper.id });
    for (const amount of [10, 9, 8]) {
      api.recordSetLog(before.exercises[0].id, { setType: "working", measure: "reps", amount, loadKg: kg(60), rir: 2 });
    }
    api.finishSession(before.id);
    jest.setSystemTime(START);
    const { id } = api.startSession({ workoutTemplateId: upper.id });
    launch(api);
    // The player, which is the set screen and the rest's.
    await render(
      <SafeAreaProvider
        initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 24, right: 0, bottom: 16, left: 0 } }}
      >
        <AppDataProvider api={api}>
          <LiveSession sessionId={id} />
        </AppDataProvider>
      </SafeAreaProvider>,
    );

    expect(screen.getByLabelText("Load (kg) set 1 Bench Press")).toHaveDisplayValue("60");
    expect(screen.getByLabelText("Reps set 1 Bench Press")).toHaveDisplayValue("10");
    expect(mockSystem.shown!.next).toMatchObject({ load: "60 kg", reps: 10 });

    jest.setSystemTime(START + 1000);
    await press("Done, set 1 Bench Press");
    expect(screen.getByRole("button", { name: /^Next set, set 2 of 3: Bench Press, 60 kg × 9 reps$/ })).toBeTruthy();
    expect(mockSystem.shown!.next).toMatchObject({ load: "60 kg", reps: 9 });

    await press("Whole plan");
    // The plan's table takes the focus a moment after it opens.
    await typingSettles();
    expect(screen.getByLabelText("Load (kg) set 2 Bench Press")).toHaveDisplayValue("60");
    expect(screen.getByLabelText("Reps set 2 Bench Press")).toHaveDisplayValue("9");
    expect(screen.getByLabelText("Reps set 3 Bench Press")).toHaveDisplayValue("8");
  });
});

describe("an Exercise removed from the Session", () => {
  it("leaves the notification, with the rest that followed its set", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    launch(api);
    await openSession(api, session.id);
    const benchSet = { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null } as const;
    await act(async () => {
      liveSessionOf(api, session.id).logBeside(session.exercises[0].id, benchSet, Date.now());
    });
    expect(mockSystem.shown!.rest).not.toBeNull();
    const live = liveSessionOf(api, session.id);
    await act(async () => {
      live.remove(live.read().session.exercises[0]);
    });
    expect(mockSystem.shown!.next!.exercise).toBe("Fly");
    expect(mockSystem.shown!.rest).toBeNull();
  });
});
