import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { AppState, PermissionsAndroid, Platform, type AppStateStatus } from "react-native";
import EditProgramRoute from "../app/(tabs)/(train)/programs/[id]";
import TrainScreen from "../app/(tabs)/(train)/index";
import type { ReminderPushBack, WorkoutReminder } from "../modules/session-notification/workout-reminder";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { sessionStoreOf } from "../src/components/session/sessionStore";
import { UNDO_MS } from "../src/components/useUndoableDelete";
import { startReminder } from "../src/components/workoutReminder";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { textProblems } from "./support/rendered-text";

const mockRoute = { id: "" };
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useLocalSearchParams: () => mockRoute,
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  Stack: { Screen: () => null },
}));
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));
/** Android's side: what it reminds of, and what was pressed in the notification. */
const mockPhone = {
  reminder: null as WorkoutReminder | null,
  pressed: null as ReminderPushBack | null,
  listeners: new Set<() => void>(),
};
jest.mock("../modules/session-notification/workout-reminder", () => ({
  __esModule: true,
  default: {
    remind: (reminder: WorkoutReminder) => {
      mockPhone.reminder = reminder;
    },
    clear: () => {
      mockPhone.reminder = null;
    },
    takePushBack: () => {
      const { pressed } = mockPhone;
      mockPhone.pressed = null;
      return pressed;
    },
    addListener: (_: "pushedBack", listener: () => void) => {
      mockPhone.listeners.add(listener);
      return { remove: () => mockPhone.listeners.delete(listener) };
    },
  },
}));
// Leave to notify is asked through the Session's module, which is there on a phone.
jest.mock("../modules/session-notification", () => ({ __esModule: true, default: {} }));
jest.setTimeout(60000);

const bench: BundledExercise = {
  id: "bench",
  name: "Bench Press",
  equipment: "barbell",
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
};
const MON = "2026-12-28";
const TUE = "2026-12-29";
const WED = "2026-12-30";
const MON_WED_FRI = { weekdays: [0, 2, 4], time: 18 * 60 };

/** Upper A, with an Exercise, and Lower A in turn; Training Days unless told otherwise. */
const setup = (trainingDays: typeof MON_WED_FRI | null = MON_WED_FRI) => {
  const api = createAppDataApi(openTestDatabase(), [bench]);
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  api.addWorkoutTemplate(program.id, "Lower A");
  api.addExerciseSlot(upper.id, "bench");
  api.setTrainingDays(program.id, trainingDays);
  mockRoute.id = program.id;
  return { api, program, upper };
};
const show = (api: AppDataApi, element: React.ReactElement) => render(<AppDataProvider api={api}>{element}</AppDataProvider>);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));
const toggle = (day: string) => fireEvent.press(screen.getByRole("checkbox", { name: day }));
/** What the pill says, without the glyph of its icon. */
const pill = () => within(screen.getByTestId("planned-day")).getByText(/\d/);

let stops: (() => void)[] = [];
const launch = (api: AppDataApi) => {
  const stop = startReminder(api);
  stops.push(stop);
};
/** "Tomorrow" in the notification, with the app's JavaScript running. */
const pressTomorrow = (pushBack: ReminderPushBack) =>
  act(() => {
    mockPhone.pressed = pushBack;
    for (const listener of mockPhone.listeners) listener();
  });

beforeEach(() => {
  // Monday noon. The test renderer needs real timeouts to settle, except where a test lets time pass.
  jest.useFakeTimers({
    now: new Date(2026, 11, 28, 12),
    doNotFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate", "nextTick", "queueMicrotask"],
  });
  Object.assign(mockPhone, { reminder: null, pressed: null });
});
afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("Train with Training Days", () => {
  it("says the day of the Next Up, and marks the days still to come", async () => {
    const { api } = setup();
    await show(api, <TrainScreen />);
    expect(pill()).toHaveTextContent("Today 18:00");
    expect(screen.getByLabelText("This week: no Sessions yet; planned Monday, Wednesday, Friday")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it.each([
    [29, "Tomorrow 18:00"],
    [31, "Tomorrow 18:00"],
  ])("on December %i says %s", async (date, text) => {
    jest.setSystemTime(new Date(2026, 11, date, 12));
    await show(setup().api, <TrainScreen />);
    expect(pill()).toHaveTextContent(text);
  });

  it("goes on to the next Training Day once this one is done", async () => {
    const { api, upper } = setup();
    api.finishSession(api.startSession({ workoutTemplateId: upper.id }).id);
    await show(api, <TrainScreen />);
    expect(pill()).toHaveTextContent("Wed 18:00");
    expect(screen.getByLabelText("This week: Sessions on Monday; planned Wednesday, Friday")).toBeTruthy();
  });

  it("names the date of a day a week off, which is not this week's", async () => {
    const { api } = setup({ weekdays: [0], time: 7 * 60 + 15 });
    api.finishSession(api.startSession().id);
    await show(api, <TrainScreen />);
    expect(pill()).toHaveTextContent("Mon 4 Jan 07:15");
  });

  it("pushes the workout back a day in one press, and Undo takes it back", async () => {
    const { api } = setup();
    await show(api, <TrainScreen />);
    await press("Push back Upper A to Tuesday 29 December");
    expect(pill()).toHaveTextContent("Tomorrow 18:00");
    expect(screen.getByText("Moved to Tue 18:00")).toBeTruthy();
    expect(screen.getByLabelText("This week: no Sessions yet; planned Tuesday, Wednesday, Friday")).toBeTruthy();
    expect(mockPhone.reminder!.days.slice(0, 3)).toEqual([TUE, WED, "2027-01-01"]);
    expect(textProblems()).toEqual([]);

    await press("Push back Upper A to Wednesday 30 December");
    expect(screen.getByText("Moved to Wed 18:00")).toBeTruthy();
    await press("Undo");
    expect(pill()).toHaveTextContent("Tomorrow 18:00");
    expect(screen.queryByText(/^Moved to/)).toBeNull();
    expect(mockPhone.reminder!.days[0]).toBe(TUE);
  });

  it("offers Undo for a while only", async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 28, 12) });
    await show(setup().api, <TrainScreen />);
    await press(/^Push back/);
    await act(async () => jest.advanceTimersByTime(UNDO_MS));
    expect(screen.queryByText("Moved to Tue 18:00")).toBeNull();
    expect(pill()).toHaveTextContent("Tomorrow 18:00");
  });

  it("offers the days to move it to from the pill, and back to the plan once it was moved", async () => {
    const { api } = setup({ weekdays: [0, 3], time: 18 * 60 });
    await show(api, <TrainScreen />);
    await press("Planned Today 18:00, move Upper A");
    expect(screen.getByText("Move Upper A")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tomorrow" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Wednesday 30 December" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back to the plan" })).toBeNull();
    expect(screen.getByText("Next training day")).toBeTruthy();
    expect(textProblems()).toEqual([]);
    await press("Thursday 31 December");
    expect(screen.queryByText("Move Upper A")).toBeNull();
    expect(pill()).toHaveTextContent("Thu 18:00");

    await press("Planned Thu 18:00, move Upper A");
    await press("Back to the plan");
    expect(pill()).toHaveTextContent("Today 18:00");
    expect(screen.getByText("Moved to Mon 18:00")).toBeTruthy();
  });

  it("says no day while a Session is unfinished", async () => {
    const { api } = setup();
    api.startSession();
    await show(api, <TrainScreen />);
    expect(screen.queryByTestId("planned-day")).toBeNull();
    expect(screen.getByLabelText("This week: no Sessions yet")).toBeTruthy();
  });

  it("offers to set them, and then says the day", async () => {
    const { api, program } = setup(null);
    await show(api, <TrainScreen />);
    expect(screen.queryByTestId("planned-day")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Push back/ })).toBeNull();
    await press("Set training days");
    await toggle("Monday");
    await press("Save training days");
    expect(pill()).toHaveTextContent("Today 18:00");
    expect(api.getTrainingDays(program.id)).toEqual({ weekdays: [0], time: 1080 });
  });
});

describe("a Program's Training Days", () => {
  const permission = () => {
    jest.replaceProperty(Platform, "OS", "android");
    jest.spyOn(Platform, "Version", "get").mockReturnValue(34);
    return jest.spyOn(PermissionsAndroid, "request").mockResolvedValue("granted");
  };

  it("are chosen with a time and a Reminder, which asks for leave to notify", async () => {
    const asked = permission();
    const { api, program } = setup(null);
    await show(api, <EditProgramRoute />);
    expect(screen.getByText("Not set")).toBeTruthy();
    await press("Training days");
    expect(screen.getByRole("button", { name: "Save training days" })).toBeDisabled();
    // In the order of the week, whichever is pressed first.
    await toggle("Friday");
    await toggle("Monday");
    await toggle("Sunday");
    await toggle("Sunday");
    expect(screen.getByRole("checkbox", { name: "Monday" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Sunday" })).not.toBeChecked();
    await press("Decrease Hour");
    await press("Increase Minutes");
    await press("Increase Minutes");
    await press("Reminder: 1 h before");
    await fireEvent.press(screen.getByRole("radio", { name: "2 h before" }));
    expect(textProblems()).toEqual([]);
    expect(asked).not.toHaveBeenCalled();
    await press("Save training days");
    expect(screen.getByText("Mon, Fri · 17:30")).toBeTruthy();
    expect(api.getTrainingDays(program.id)).toEqual({ weekdays: [0, 4], time: 17 * 60 + 30 });
    expect(mockPhone.reminder).toMatchObject({ title: "Upper A at 17:30", minutesBefore: 120 });
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("say so where Android lets no Reminder through", async () => {
    permission().mockResolvedValue("denied");
    const { api, program } = setup(null);
    await show(api, <EditProgramRoute />);
    await press("Training days");
    // A time alone is no plan.
    await toggle("Monday");
    await press("Increase Hour");
    await toggle("Monday");
    expect(screen.getByRole("button", { name: "Save training days" })).toBeDisabled();
    await toggle("Monday");
    await press("Save training days");
    expect(api.getTrainingDays(program.id)).toEqual({ weekdays: [0], time: 19 * 60 });
    expect(screen.getByRole("button", { name: "Notifications are off" })).toBeTruthy();
    // It is saved all the same, so leaving asks nothing and the Program shows it.
    await press("Close");
    expect(screen.queryByText("Unsaved changes.")).toBeNull();
    expect(screen.getByText("Mon · 19:00")).toBeTruthy();
  });

  it("go on past midnight, either way", async () => {
    const { api, program } = setup({ weekdays: [0], time: 0 });
    await show(api, <EditProgramRoute />);
    await press("Training days");
    await press("Decrease Minutes");
    expect(screen.getByLabelText("Hour 23")).toBeTruthy();
    expect(screen.getByLabelText("Minutes 45")).toBeTruthy();
    await press("Increase Hour");
    await press("Save training days");
    expect(api.getTrainingDays(program.id)!.time).toBe(45);
  });

  it("are taken away with the last weekday, and ask for nothing", async () => {
    const asked = permission();
    const { api, program } = setup({ weekdays: [0], time: 1080 });
    await show(api, <EditProgramRoute />);
    await press("Training days");
    await toggle("Monday");
    await press("Save training days");
    expect(api.getTrainingDays(program.id)).toBeNull();
    expect(screen.getByText("Not set")).toBeTruthy();
    expect(mockPhone.reminder).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });

  it("ask before a change is thrown away", async () => {
    const { api, program } = setup();
    await show(api, <EditProgramRoute />);
    await press("Training days");
    await toggle("Sunday");
    await fireEvent(screen.getByTestId("bottom-sheet"), "requestClose");
    await press("Discard changes");
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
    expect(api.getTrainingDays(program.id)).toEqual(MON_WED_FRI);
  });
});

describe("the Reminder", () => {
  it("is of the Next Up, on its Planned Day and those it moves to by itself", () => {
    const { api, upper } = setup();
    launch(api);
    expect(mockPhone.reminder).toEqual({
      workoutTemplateId: upper.id,
      title: "Upper A at 18:00",
      text: "1 Exercise",
      link: `trainingtracker://sessions/start?workoutTemplateId=${upper.id}`,
      time: 1080,
      minutesBefore: 60,
      days: expect.arrayContaining([MON, WED, "2027-01-01"]),
    });
    // Four weeks, and then it is quiet.
    expect(mockPhone.reminder!.days.at(-1)).toBe("2027-01-25");
  });

  it("is none when it is off, without Training Days, and during a Session", () => {
    const { api, program, upper } = setup();
    launch(api);
    const session = api.startSession({ workoutTemplateId: upper.id });
    sessionStoreOf(api).saved();
    expect(mockPhone.reminder).toBeNull();
    api.finishSession(session.id);
    sessionStoreOf(api).closed();
    expect(mockPhone.reminder).toMatchObject({ title: "Lower A at 18:00", text: "" });
    expect(mockPhone.reminder!.days[0]).toBe(WED);

    const background = () => {
      for (const [, listener] of listening.mock.calls) (listener as (state: AppStateStatus) => void)("background");
    };
    const listening = jest.spyOn(AppState, "addEventListener");
    launch(api);
    api.setReminder("off");
    background();
    expect(mockPhone.reminder).toBeNull();
    api.setReminder("at-time");
    background();
    expect(mockPhone.reminder).toMatchObject({ minutesBefore: 0 });
    api.setTrainingDays(program.id, null);
    background();
    expect(mockPhone.reminder).toBeNull();
  });

  it("pushes back from the notification while the app was closed", () => {
    const { api, upper } = setup();
    mockPhone.pressed = { workoutTemplateId: upper.id, day: TUE };
    launch(api);
    expect(api.getPlannedNextUp()).toMatchObject({ day: TUE });
    expect(mockPhone.reminder!.days[0]).toBe(TUE);
  });

  it("pushes back from the notification while Train is open, which shows it", async () => {
    const { api, upper } = setup();
    launch(api);
    await show(api, <TrainScreen />);
    await pressTomorrow({ workoutTemplateId: upper.id, day: TUE });
    expect(pill()).toHaveTextContent("Tomorrow 18:00");
  });

  it("leaves a workout alone that is no longer the Next Up", async () => {
    const { api, upper } = setup();
    api.finishSession(api.startSession({ workoutTemplateId: upper.id }).id);
    launch(api);
    await pressTomorrow({ workoutTemplateId: upper.id, day: TUE });
    expect(api.getPlannedNextUp()).toMatchObject({ workoutTemplate: { name: "Lower A" }, day: WED });
    await pressTomorrow({ workoutTemplateId: "gone", day: TUE });
    expect(mockPhone.reminder!.days[0]).toBe(WED);
  });
});
