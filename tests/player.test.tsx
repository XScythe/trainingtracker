import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { AccessibilityInfo, Animated, DeviceEventEmitter, Dimensions, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { LiveSession } from "../src/components/session/LiveSession";
import { liveSessionOf } from "../src/components/session/liveSessionModule";
import { sessionStoreOf } from "../src/components/session/sessionStore";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";

// The live Session as a player: the set to do, the rest that follows it by itself, and the way to the whole plan.

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  dismissTo: jest.fn(),
  setParams: jest.fn(),
  canGoBack: () => true,
};
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useRouter: () => mockRouter,
  useNavigation: () => ({ isFocused: () => true }),
  useSegments: () => [],
  useGlobalSearchParams: () => ({}),
}));
jest.mock("expo-haptics", () => ({
  impactAsync: async () => undefined,
  selectionAsync: async () => undefined,
  ImpactFeedbackStyle: { Light: "light" },
}));

const exercise = (id: string, equipment: string): BundledExercise => ({
  id,
  name: id,
  equipment,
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
});

const START = new Date(2026, 2, 11, 12).getTime();
beforeEach(() => {
  jest.useFakeTimers({ now: START });
  jest.clearAllMocks();
});
const dimensions = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  Dimensions.set(dimensions);
});

const pass = (seconds: number) => act(async () => void (await jest.advanceTimersByTimeAsync(seconds * 1000)));

/** Push A with three sets of Bench and of Row; Bench was done last week, 60 kg × 8 each time. */
const setup = async ({
  freestyle = false,
  done = false,
  before: doneBefore = !freestyle,
  superset = false,
  unilateral = false,
  view,
  loadType = "external",
}: {
  view?: string;
  loadType?: "external" | "time" | "distance";
  freestyle?: boolean;
  done?: boolean;
  before?: boolean;
  superset?: boolean;
  unilateral?: boolean;
} = {}) => {
  const api = createAppDataApi(openTestDatabase(), [
    { ...exercise("Bench", "barbell"), unilateral, loadType },
    exercise("Row", "dumbbell"),
  ]);
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("commercial"));
  const program = api.createProgram({ name: "Push Pull", goalProfile: "Hypertrophy" });
  const push = api.addWorkoutTemplate(program.id, "Push A");
  for (const id of ["Bench", "Row"]) api.addExerciseSlot(push.id, id);
  if (superset)
    api.groupSuperset(
      push.id,
      api.listExerciseSlots(push.id).map(({ id }) => id),
    );
  if (doneBefore) {
    jest.setSystemTime(START - 7 * 86_400_000);
    const before = api.startSession({ workoutTemplateId: push.id });
    for (let i = 0; i < 3; i++) {
      api.recordSetLog(before.exercises[0].id, {
        setType: "working",
        measure: "reps",
        amount: 8,
        loadKg: kg(60),
        rir: null,
      });
    }
    api.finishSession(before.id);
    jest.setSystemTime(START);
  }
  const session = api.startSession(freestyle ? {} : { workoutTemplateId: push.id });
  const set = {
    setType: "working",
    measure: "reps",
    amount: 8,
    loadKg: kg(62.5),
    rir: null,
  } as const;
  if (done) for (const { id } of session.exercises) for (let i = 0; i < 3; i++) api.recordSetLog(id, set);
  const route = (asked: string | undefined) => (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 360, height: 800 },
        insets: { top: 24, right: 0, bottom: 16, left: 0 },
      }}
    >
      <AppDataProvider api={api}>
        <LiveSession sessionId={session.id} view={asked} />
      </AppDataProvider>
    </SafeAreaProvider>
  );
  const { rerender } = await render(route(view));
  return { api, id: session.id, open: (next?: string) => rerender(route(next)) };
};

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.press(button(name));
const load = (set: number, name = "Bench") => screen.getByLabelText(`Load (kg) set ${set} ${name}`);
const reps = (set: number, name = "Bench") => screen.getByLabelText(`Reps set ${set} ${name}`);
const fill = async (set: number, loadText: string, repsText: string, name = "Bench") => {
  await fireEvent.changeText(load(set, name), loadText);
  await fireEvent.changeText(reps(set, name), repsText);
};
/** The load of an Exercise's first set, seen while the rest before it runs. */
const peekLoad = async (name: string) => {
  await press(/^Next/);
  return load(1, name);
};
const logs = (api: AppDataApi, id: string, at = 0) => api.getSession(id)!.exercises[at].setLogs;
const expectTexts = (testID: string, texts: string[]) => {
  const shown = screen.getAllByTestId(testID);
  expect(shown).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(shown[i]).toHaveTextContent(text);
};
const expectPosition = (text: string | RegExp) => expect(screen.getByTestId("set-position")).toHaveAccessibleName(text);
/** Longer than a double tap. */
const logSet = async (name: string) => {
  await pass(1);
  await press(`Done, ${name}`);
};

/** A finger moved over the player by `dx` and `dy`, as Android reports it. */
const swipe = async (dy: number, dx = 0) => {
  const at = (pageX: number, pageY: number) => ({ nativeEvent: { pageX, pageY } });
  const player = screen.getByTestId("player");
  await fireEvent(player, "startShouldSetResponderCapture", at(200, 300));
  await fireEvent(player, "responderRelease", at(200 + dx, 300 + dy));
};

describe("the address that asks for the whole plan", () => {
  it("opens the Session with the plan over it, and again when asked again after it was closed", async () => {
    const { open } = await setup({ view: "plan" });
    expect(button("Close plan")).toBeTruthy();
    expect(mockRouter.setParams).toHaveBeenCalledWith({ view: undefined });
    await open();
    await press("Close plan");
    await open("plan");
    expect(button("Close plan")).toBeTruthy();
  });
});

describe("the set to do", () => {
  it("fills the screen, with last time's set and how this one stands against it", async () => {
    await setup();
    await fill(1, "60", "8");
    expectPosition("Set 1 of 3");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
    expect(screen.getByTestId("previous-set")).toHaveTextContent(/60 × 8/);
    expect(screen.getByTestId("set-comparison")).toHaveTextContent("same");
    await press("Increase Reps set 1 Bench");
    expect(screen.getByTestId("set-comparison")).toHaveTextContent("+1 rep");
    expect(textProblems()).toEqual([]);
  });

  it("steps the load by what the Gym Profile can make, and the reps by one", async () => {
    await setup();
    await fill(1, "60", "8");
    await press("Increase Load (kg) set 1 Bench");
    expect(load(1)).toHaveDisplayValue("62.5");
    await press("Decrease Load (kg) set 1 Bench");
    await press("Decrease Load (kg) set 1 Bench");
    expect(load(1)).toHaveDisplayValue("57.5");
    await press("Decrease Reps set 1 Bench");
    expect(reps(1)).toHaveDisplayValue("7");
  });

  it("takes last time's numbers back at a tap", async () => {
    await setup();
    await fill(1, "40", "3");
    await press(/^Previous set 1 Bench/);
    expect(load(1)).toHaveDisplayValue("60");
    expect(reps(1)).toHaveDisplayValue("8");
  });

  it("changes the Set Type and RIR in the set's sheet", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await press("Options set 1 Bench");
    await fireEvent.press(screen.getByRole("radio", { name: "RIR 2 set 1 Bench" }));
    await press("Done set 1 Bench");
    await logSet("set 1 Bench");
    expect(logs(api, id)[0]).toMatchObject({ rir: 2, setType: "working" });
  });

  it("changes the load of the sets after it with one that is logged heavier, and leaves their reps", async () => {
    await setup();
    const planned = reps(1).props.value;
    await fireEvent.changeText(load(1), "65");
    await logSet("set 1 Bench");
    await fireEvent.press(screen.getByTestId("rest-next"));
    expect(load(2)).toHaveDisplayValue("65");
    expect(reps(2)).toHaveDisplayValue(planned);
  });

  it("follows the load of a logged set that is put right, and leaves another Exercise alone", async () => {
    await setup();
    await fireEvent.changeText(load(1), "65");
    await logSet("set 1 Bench");
    await press("Undo set 1 Bench");
    await fireEvent.changeText(load(1), "57.5");
    await logSet("set 1 Bench");
    await fireEvent.press(screen.getByTestId("rest-next"));
    expect(load(2)).toHaveDisplayValue("57.5");
    await swipe(10, -120);
    expect(load(1, "Row")).toHaveDisplayValue("");
  });

  it("shows the last times in the set's sheet, and none for an Exercise never done", async () => {
    await setup();
    await press("Options set 1 Bench");
    // Folded until asked for.
    expect(screen.queryByTestId("last-time")).toBeNull();
    await press("Last times");
    expectTexts("last-time", ["4 Mar60 kg × 8 · 8 · 8"]);
    await press("Done set 1 Bench");
    await swipe(10, -120);
    await press("Options set 1 Row");
    expect(screen.queryByRole("button", { name: "Last times" })).toBeNull();
  });

  it.each([
    [320, "Set 1 of 3"],
    [900, "Set 1"],
  ])("says of how many the set is on a screen %i dp wide that has no room for the others", async (width, text) => {
    Dimensions.set({ window: { width, height: 640, scale: 2, fontScale: 1 } });
    await setup();
    expect(screen.getByTestId("set-position")).toHaveTextContent(text);
  });

  it("has no clock before the first rest", async () => {
    await setup();
    expectPosition("Set 1 of 3");
    expect(screen.queryByTestId("set-clock")).toBeNull();
  });

  it("shows the Exercise's demo at a press on its photo", async () => {
    await setup();
    await press("How to do Bench");
    expect(button(/^Close/)).toBeTruthy();
  });

  it("goes to the Exercise after and before with a swipe, and back with the control, and leaves the sets of the other to do", async () => {
    const { api, id } = await setup();
    expect(button("Previous Exercise")).toBeDisabled();
    await swipe(10, -120);
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Row");
    await press("Previous Exercise: Bench");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
    await swipe(10, -120);
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Row");
    await swipe(10, 120);
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
    expect(api.getSession(id)!.exercises.map(({ status, setLogs }) => [status, setLogs.length])).toEqual([
      ["active", 0],
      ["active", 0],
    ]);
  });

  it("has adding an Exercise after the last one", async () => {
    await setup();
    await swipe(10, -120);
    // A stray swipe leads to no other screen; the button does.
    await swipe(10, -120);
    expect(mockRouter.push).not.toHaveBeenCalled();
    await press("More options");
    await press("Add Exercise");
    expect(mockRouter.push).toHaveBeenCalledWith(expect.objectContaining({ pathname: "/sessions/[id]/add-exercise" }));
  });

  it("cannot be logged without a number", async () => {
    await setup();
    await fireEvent.changeText(reps(1), "");
    expect(button("Done, set 1 Bench")).toBeDisabled();
  });
});

describe("the rest", () => {
  it("opens once a set is done, counts down, and gives way by itself to the next set, with its clock, when it is over", async () => {
    const { api, id } = await setup();
    await fill(1, "62.5", "8");
    await logSet("set 1 Bench");
    expect(logs(api, id)).toHaveLength(1);
    const { rest } = api.getSession(id)!;
    const seconds = (rest!.endsAt - rest!.startedAt) / 1000;
    expect(screen.getByLabelText(/^Rest \d+ minutes?( \d+ seconds?)?$/)).toBeTruthy();
    expect(screen.getByTestId("set-personal-record")).toHaveAccessibleName(/^Personal Record\. .*\. \+2\.5 kg against last time$/);
    expect(button(/^Next set, set 2 of 3: Bench/)).toBeTruthy();
    expect(textProblems()).toEqual([]);

    await pass(seconds);
    expectPosition("Set 2 of 3");
    expect(screen.queryByTestId("rest-timer")).toBeNull();
    await pass(12);
    expect(screen.getByTestId("set-clock")).toHaveTextContent("12s");
    expect(screen.getByTestId("set-clock")).toHaveAccessibleName("Set under way for 12 seconds");
  });

  it("is ended early by Start, from which the set's clock runs", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await pass(1);
    await press("Start set");
    expect(api.getSession(id)!.rest).toBeNull();
    expectPosition("Set 2 of 3");
    await pass(7);
    expect(screen.getByTestId("set-clock")).toHaveTextContent("7s");
  });

  const hint = () => screen.getByTestId("probably-done");
  /** The first set logged and its rest ended by Start: the second is under way. */
  const secondSet = async (options?: Parameters<typeof setup>[0]) => {
    const context = await setup(options);
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await pass(1);
    await press("Start set");
    return context;
  };

  it("asks whether the set is done once its clock passes 90 s, and no longer once it is logged", async () => {
    await secondSet();
    await pass(89);
    expect(hint()).toHaveTextContent("");
    await pass(1);
    expect(hint()).toHaveTextContent("Done with this set?");
    expect(textProblems()).toEqual([]);
    await logSet("set 2 Bench");
    await pass(1);
    await press("Start set");
    expect(hint()).toHaveTextContent("");
  });

  it("has the question's line in a polite live region before it asks, so that a screen reader hears it", async () => {
    await secondSet();
    const line = hint();
    expect(line.props.accessibilityLiveRegion).toBe("polite");
    await pass(90);
    // The same line, filled: a screen reader hears only what changed in it. That nothing moves with it is shown on a device.
    expect(hint()).toBe(line);
  });

  it.each([
    // The Set Prescription asks for 30 to 60 s, which take 45 s, and for 1 to 2 km, which take 9 minutes.
    ["time", "Seconds", "45", 90],
    ["distance", "Distance (km)", "1", 1080],
  ] as const)("asks twice as long after as a set of %s should take, and of a rest that ran out", async (loadType, field, amount, after) => {
    const { api, id } = await setup({ loadType, before: false });
    await fireEvent.changeText(screen.getByLabelText(`${field} set 1 Bench`), amount);
    await logSet("set 1 Bench");
    const { rest } = api.getSession(id)!;
    await pass((rest!.endsAt - Date.now()) / 1000);
    await pass(after - 1);
    expect(hint()).toHaveTextContent("");
    await pass(1);
    expect(hint()).toHaveTextContent("Done with this set?");
  });

  it("asks for an Exercise without a Set Prescription too", async () => {
    const { api, id } = await setup({ freestyle: true });
    await act(async () => liveSessionOf(api, id).addExercise("Bench", { go: true }));
    await fill(1, "60", "30");
    await logSet("set 1 Bench");
    await pass(1);
    await press("Start set");
    // Goes by the 30 reps the set reads, which take two minutes.
    await pass(239);
    expect(hint()).toHaveTextContent("");
    await pass(1);
    expect(hint()).toHaveTextContent("Done with this set?");
  });

  it("never asks before the first set of a Session, which has no clock", async () => {
    await setup();
    await pass(3600);
    expect(hint()).toHaveTextContent("");
    await swipe(10, -120);
    await pass(3600);
    expect(hint()).toHaveTextContent("");
  });

  it("stops asking when the rest is gone back to, and asks again of the set begun after it", async () => {
    await secondSet();
    await pass(90);
    await press("Back to rest");
    expect(screen.queryByTestId("probably-done")).toBeNull();
    await pass(1);
    await press("Start set");
    expect(hint()).toHaveTextContent("");
  });

  it("stops asking when another Exercise is turned to, and counts that one's set from then", async () => {
    await secondSet();
    await pass(90);
    await swipe(10, -120);
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Row");
    expect(hint()).toHaveTextContent("");
    await pass(89);
    expect(hint()).toHaveTextContent("");
    await pass(1);
    expect(hint()).toHaveTextContent("Done with this set?");
    await press("Previous Exercise: Bench");
    expect(hint()).toHaveTextContent("");
  });

  /** The classes of the ground the set's clock stands on. */
  const clockGround = () => String(screen.getByTestId("set-clock-ground").props.className).split(" ");

  it.each([
    ["a numbered set", async () => undefined],
    [
      "a warm-up",
      async (api: AppDataApi, id: string) => {
        const live = liveSessionOf(api, id);
        await act(async () => live.warmUp(live.read().exercises[0], [{ reps: 5, loadKg: kg(20) }]));
      },
    ],
    [
      "the one mark that stands alone",
      async () => {
        await act(async () => Dimensions.set({ window: { ...dimensions.window, width: 320, fontScale: 2 } }));
      },
    ],
  ] as const)("keeps the guide's corners and grid as the clock of %s turns to warning", async (_, arrange) => {
    const { api, id } = await secondSet();
    await arrange(api, id);
    await pass(90);
    const ground = clockGround();
    expect(ground).toContain("bg-warning");
    expect(ground).not.toContain("rounded-full");
    expect(ground.filter((name) => /\d\.5$/.test(name))).toEqual([]);
  });

  /** An Exercise without a Set Prescription, its first set logged and the second under way. */
  const unprescribed = async (loadType: "external" | "time" | "distance", field: string, amount: string) => {
    const { api, id } = await setup({ freestyle: true, loadType });
    await act(async () => liveSessionOf(api, id).addExercise("Bench", { go: true }));
    if (loadType === "external") await fireEvent.changeText(load(1), "60");
    await fireEvent.changeText(screen.getByLabelText(`${field} set 1 Bench`), amount);
    await logSet("set 1 Bench");
    await pass(1);
    await press("Start set");
    return {
      api,
      id,
      type: (to: string) => fireEvent.changeText(screen.getByLabelText(`${field} set 2 Bench`), to),
    };
  };

  it.each([
    ["external", "Reps", "11", "30"],
    ["time", "Seconds", "45", "60"],
    ["distance", "Distance (km)", "0.125", "0.2"],
  ] as const)("goes on asking of a set of %s typed to take longer once it asked", async (loadType, field, amount, longer) => {
    const { type } = await unprescribed(loadType, field, amount);
    await pass(100);
    expect(hint()).toHaveTextContent("Done with this set?");
    await type(longer);
    expect(hint()).toHaveTextContent("Done with this set?");
    // Nor does a blank field, or one typed shorter, and then longer again.
    await type("");
    expect(hint()).toHaveTextContent("Done with this set?");
    await type(amount);
    await type(longer);
    expect(hint()).toHaveTextContent("Done with this set?");
  });

  it("goes on asking of a set stepped to more reps once it asked", async () => {
    await unprescribed("external", "Reps", "11");
    await pass(92);
    await press("Increase Reps set 2 Bench");
    expect(hint()).toHaveTextContent("Done with this set?");
  });

  it("goes on asking where the logged set its numbers come from is put right", async () => {
    const { api, id } = await unprescribed("external", "Reps", "11");
    await pass(92);
    const live = liveSessionOf(api, id);
    const [of] = live.read().exercises;
    await act(async () => live.edit(of, of.exercise.setLogs[0], { amount: "30" }, { now: Date.now() }));
    expect(screen.getByLabelText("Reps set 2 Bench")).toHaveDisplayValue("30");
    expect(hint()).toHaveTextContent("Done with this set?");
  });

  it("goes on asking where a warm-up is put before the set under way", async () => {
    const { api, id } = await unprescribed("external", "Reps", "30");
    await pass(241);
    const live = liveSessionOf(api, id);
    const [of] = live.read().exercises;
    await act(async () => live.warmUp(of, [{ reps: 40, loadKg: kg(20) }]));
    expect(screen.getByTestId("set-position")).toHaveAccessibleName(/^Warm-up/);
    expect(hint()).toHaveTextContent("Done with this set?");
  });

  it("asks later of a set typed to take longer before it asked", async () => {
    const { type } = await unprescribed("external", "Reps", "11");
    await pass(50);
    await type("30");
    await pass(189);
    expect(hint()).toHaveTextContent("");
    await pass(1);
    expect(hint()).toHaveTextContent("Done with this set?");
  });

  const keyboard = (height: number) =>
    act(async () =>
      DeviceEventEmitter.emit(height ? "keyboardDidShow" : "keyboardDidHide", {
        endCoordinates: { height },
      }),
    );

  it("goes on asking while a number is typed, in the same line as after it", async () => {
    await secondSet();
    await pass(90);
    const line = hint();
    await keyboard(300);
    // That it is in sight above the keyboard, Jest cannot say: `.maestro/session.yaml` does.
    expect(hint()).toHaveTextContent("Done with this set?");
    expect(hint()).toBe(line);
    await keyboard(0);
    expect(hint()).toBe(line);
  });

  it("comes while a number is typed too", async () => {
    await secondSet();
    await keyboard(500);
    await pass(90);
    expect(hint()).toHaveTextContent("Done with this set?");
  });

  it("is held where it is, says so, and runs on from there", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await pass(30);
    const left = screen.getByTestId("rest-timer").props.accessibilityLabel;
    await press("Pause rest");
    expect(screen.getByTestId("rest-caption")).toHaveTextContent("Paused");
    await pass(600);
    expect(screen.getByTestId("rest-timer")).toHaveAccessibleName(left);
    expect(textProblems()).toEqual([]);
    await press("Continue rest");
    expect(screen.queryByTestId("rest-caption")).toBeNull();
    expect(screen.getByTestId("rest-timer")).toHaveAccessibleName(left);
    await pass((api.getSession(id)!.rest!.endsAt - Date.now()) / 1000);
    expectPosition("Set 2 of 3");
  });

  it("asks how many reps were done, and follows the answer", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    const before = api.getSession(id)!.rest!.endsAt;
    expect(screen.getByTestId("reps-done")).toHaveTextContent("8");
    await press("Decrease Reps done set 1 Bench");
    await press("Decrease Reps done set 1 Bench");
    expect(screen.getByTestId("reps-done")).toHaveTextContent("6");
    expect(logs(api, id)).toHaveLength(1);
    expect(logs(api, id)[0].amount).toBe(6);
    expect(api.getSession(id)!.rest!.endsAt).toBeGreaterThan(before);
    await press("Increase Reps done set 1 Bench");
    await press("Increase Reps done set 1 Bench");
    expect(api.getSession(id)!.rest!.endsAt).toBe(before);
  });

  it("says a Personal Record in the place of the comparison, for as long as the reps make one", async () => {
    await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    expect(screen.getByTestId("set-comparison")).toHaveAccessibleName("the same against last time");
    await press("Increase Reps done set 1 Bench");
    expect(screen.getByTestId("set-personal-record")).toHaveAccessibleName(/^Personal Record\. .*\. \+1 rep against last time$/);
    expect(screen.queryByTestId("set-comparison")).toBeNull();
    await press("Decrease Reps done set 1 Bench");
    expect(screen.queryByTestId("set-personal-record")).toBeNull();
  });

  it("offers no reps below one", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "1");
    await logSet("set 1 Bench");
    await press("Decrease Reps done set 1 Bench");
    expect(logs(api, id)[0].amount).toBe(1);
  });

  it("adapts to how hard the set was, said with one press", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    const before = api.getSession(id)!.rest!.endsAt;
    await fireEvent.press(screen.getByRole("radio", { name: "RIR 0 set 1 Bench" }));
    expect(logs(api, id)[0].rir).toBe(0);
    expect(api.getSession(id)!.rest!.endsAt).toBeGreaterThan(before);
    expect(screen.getByTestId("rest-caption")).toHaveTextContent("Longer rest: set to failure");
    await fireEvent.press(screen.getByRole("radio", { name: "RIR 0 set 1 Bench" }));
    expect(logs(api, id)[0].rir).toBeNull();
    expect(api.getSession(id)!.rest!.endsAt).toBe(before);
  });

  it("takes the set back, its numbers ready to be put right", async () => {
    const { api, id } = await setup();
    await fill(1, "72.5", "5");
    await logSet("set 1 Bench");
    await press("Undo set 1 Bench");
    expect(logs(api, id)).toHaveLength(0);
    expect(api.getSession(id)!.rest).toBeNull();
    expect(load(1)).toHaveDisplayValue("72.5");
    expect(reps(1)).toHaveDisplayValue("5");
  });

  it("puts a set taken back in its own row, and leaves what is typed for the one after it", async () => {
    const { api, id } = await setup();
    await fill(1, "72.5", "5");
    await logSet("set 1 Bench");
    await press(/^Next set, set 2 of 3/);
    await fill(2, "80", "3");
    await press(/^Rest \d+ minutes?( \d+ seconds?)?$/);
    await press("Undo set 1 Bench");
    expect(load(1)).toHaveDisplayValue("72.5");
    await logSet("set 1 Bench");
    expect(logs(api, id)[0]).toMatchObject({ loadKg: 72.5, amount: 5 });
    await pass(1);
    await press("Start set");
    expect(load(2)).toHaveDisplayValue("80");
  });

  it("is not ended, nor a set logged, by a press meant for the button that was there before", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await press("Start set");
    const { rest } = api.getSession(id)!;
    expect(rest).not.toBeNull();
    await pass((rest!.endsAt - Date.now()) / 1000);
    await press("Done, set 2 Bench");
    expect(logs(api, id)).toHaveLength(1);
    await logSet("set 2 Bench");
    expect(logs(api, id)).toHaveLength(2);
  });

  it("runs on while the next set is looked at, and is gone back to", async () => {
    await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await press(/^Next set, set 2 of 3/);
    await fireEvent.changeText(load(2), "65");
    await press(/^Rest \d+ minutes?( \d+ seconds?)?$/);
    expect(button(/^Next set, set 2 of 3: Bench, 65 kg × 8 reps$/)).toBeTruthy();
  });

  it("says a Personal Record at once", async () => {
    await setup();
    await fill(1, "80", "8");
    await logSet("set 1 Bench");
    expect(screen.getByTestId("set-personal-record")).toHaveAccessibleName(/^Personal Record\. /);
  });
});

describe("going on without the planned sets left", () => {
  const statuses = (api: AppDataApi, id: string) => api.getSession(id)!.exercises.map((e) => [e.status, e.setLogs.length]);

  it("drops them, keeps the sets done, and does not come back to them", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await pass(1);
    await press("Next Exercise: Row");
    expect(screen.getByText("Skipped Bench")).toBeTruthy();
    expect(statuses(api, id)).toEqual([
      ["skipped", 1],
      ["active", 0],
    ]);
    expect(textProblems()).toEqual([]);
    await pass(400);
    expect(screen.queryByText("Skipped Bench")).toBeNull();
    for (const n of [1, 2, 3]) {
      if (screen.queryByRole("button", { name: "Start set" })) await press("Start set");
      await fill(n, "40", "10", "Row");
      await logSet(`set ${n} Row`);
      await pass(400);
    }
    expect(screen.getByText("Nothing left to do")).toBeTruthy();
    // The set done before the rest of its Exercise was dropped still counts.
    expect(screen.getByText(/^4 sets/)).toBeTruthy();
  });

  it("brings the Exercise back with a set of it that is taken back", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await pass(1);
    await press("Next Exercise: Row");
    await press("Undo set 1 Bench");
    expect(statuses(api, id)).toEqual([
      ["active", 0],
      ["active", 0],
    ]);
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
    expect(load(1)).toHaveDisplayValue("60");
  });

  it("is taken back with Undo, to the set it was at", async () => {
    const { api, id } = await setup();
    await press("Next Exercise: Row");
    await press("Undo");
    expect(screen.queryByText("Skipped Bench")).toBeNull();
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
    expectPosition("Set 1 of 3");
    expect(statuses(api, id)).toEqual([
      ["active", 0],
      ["active", 0],
    ]);
  });

  it("comes back with the set undone, which leaves nothing more to take back", async () => {
    const { api, id } = await setup();
    await logSet("set 1 Bench");
    await press("Next Exercise: Row");
    expect(statuses(api, id)[0]).toEqual(["skipped", 1]);
    await press("Undo set 1 Bench");
    expect(statuses(api, id)[0]).toEqual(["active", 0]);
    expect(screen.queryByText("Skipped Bench")).toBeNull();
  });

  it("ends the last Exercise as well, and drops one Exercise at a double press", async () => {
    const { api, id } = await setup();
    const skip = button("Next Exercise: Row");
    await fireEvent.press(skip);
    await fireEvent.press(screen.getByRole("button", { name: "Skip the sets left" }));
    expect(statuses(api, id).map(([status]) => status)).toEqual(["skipped", "active"]);
    await pass(1);
    await press("Skip the sets left");
    expect(statuses(api, id).map(([status]) => status)).toEqual(["skipped", "skipped"]);
    // The Session is over then, and not empty.
    expect(button("Finish Session")).toBeTruthy();
    await press("Undo");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Row");
  });

  it("drops a Superset's Exercises together, and brings them back together", async () => {
    const { api, id } = await setup({ superset: true });
    await press("Skip the sets left");
    expect(screen.getByText("Skipped Bench + Row")).toBeTruthy();
    expect(statuses(api, id).map(([status]) => status)).toEqual(["skipped", "skipped"]);
    await press("Undo");
    expect(statuses(api, id).map(([status]) => status)).toEqual(["active", "active"]);
  });

  it("takes back a set of a Superset's round, which no rest follows", async () => {
    const { api, id } = await setup({ superset: true });
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Row");
    expect(screen.getByText("Logged Bench")).toBeTruthy();
    await press("Undo");
    expect(logs(api, id)).toEqual([]);
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
    expect(load(1)).toHaveDisplayValue("60");
  });

  it("is brought back from the plan, with the set done still there", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await pass(1);
    await press("Next Exercise: Row");
    await press("Whole plan");
    expect(within(screen.getByTestId("not-performed")).getByText("1 set")).toBeTruthy();
    await press("Bring back Bench");
    expect(statuses(api, id)).toEqual([
      ["active", 1],
      ["active", 0],
    ]);
  });
});

describe("what comes after the rest", () => {
  it("is another Exercise after the last planned set, shown as the change it is", async () => {
    await setup();
    for (const n of [1, 2, 3]) {
      if (n > 1) {
        await pass(1);
        await press("Start set");
      }
      await fill(n, "60", "8");
      await logSet(`set ${n} Bench`);
      expect(screen.queryByTestId("next-station") !== null).toBe(n === 3);
    }
    const card = within(screen.getByTestId("next-station"));
    expect(card.getByText("Row")).toBeTruthy();
    expect(card.getByText(/^Set 1 of 3/)).toBeTruthy();
    expect(textProblems()).toEqual([]);
    await pass(1);
    await press("Start set");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Row");
  });

  it("is another set or a new Exercise when nothing was planned", async () => {
    const { api, id } = await setup({ freestyle: true });
    await act(async () => liveSessionOf(api, id).addExercise("Row", { go: true }));
    await fireEvent.changeText(load(1, "Row"), "40");
    await fireEvent.changeText(reps(1, "Row"), "10");
    await logSet("set 1 Row");
    // As many as the first time of any Exercise are expected; after them it is one more or another Exercise.
    expect(button("Next set, set 2: Row, 40 kg × 10 reps")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change to a new Exercise" })).toBeNull();
    for (const n of [2, 3]) {
      await pass(1);
      await press("Start set");
      await logSet(`set ${n} Row`);
    }
    expect(button("Extra set, set 4: Row, 40 kg × 10 reps")).toBeTruthy();
    expect(button("Finish Session")).toBeTruthy();
    expect(textProblems()).toEqual([]);
    await press("Change to a new Exercise");
    expect(mockRouter.push).toHaveBeenCalledWith(expect.objectContaining({ pathname: "/sessions/[id]/add-exercise" }));
    // The Exercise added is the one to do next, and the one left can be gone back to.
    await act(async () => liveSessionOf(api, id).addExercise("Bench", { go: true }));
    expect(button(/^Next Exercise, set 1: Bench/)).toBeTruthy();
    await pass(1);
    await press("Start set");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
    await press("Previous Exercise: Row");
    expectPosition("Set 4");
  });
});

describe("doing two Exercises back to back", () => {
  it("has them take turns, with one rest after both, until they are split again", async () => {
    const { api, id } = await setup();
    await press("More options");
    await press("Superset Bench");
    expect(textProblems()).toEqual([]);
    await press("Superset Bench with Row");
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    // No rest between the two.
    expect(api.getSession(id)!.rest).toBeNull();
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Row");
    await pass(1);
    await fill(1, "40", "10", "Row");
    await logSet("set 1 Row");
    expect(api.getSession(id)!.rest).not.toBeNull();
    expect(button(/^Next in Superset, set 2 of 3: Bench/)).toBeTruthy();
    await press("More options");
    await press("Superset Bench");
    await press("Split Superset");
    expect(api.getSession(id)!.exercises.map((e) => e.supersetId)).toEqual([null, null]);
  });
});

describe("one set more than planned", () => {
  /** Bench's three planned sets, with the rest after the last of them on. */
  const doneBench = async () => {
    const all = await setup();
    for (const n of [1, 2, 3]) {
      if (n > 1) {
        await pass(1);
        await press("Start set");
      }
      await fill(n, "60", "8");
      await logSet(`set ${n} Bench`);
    }
    return all;
  };

  it("is chosen beside the next Exercise, while the rest runs on", async () => {
    const { api, id } = await doneBench();
    const { rest } = api.getSession(id)!;
    expect(button("Start set")).toHaveTextContent(/Set 1$/);
    await press("Extra set of Bench");
    expect(button(/^Extra set, set 4 of 4: Bench/)).toBeTruthy();
    // Start says which set it begins.
    expect(button("Start set")).toHaveTextContent(/Set 4$/);
    expect(screen.getByTestId("rest-timer")).toBeTruthy();
    expect(api.getSession(id)!.rest).toEqual(rest);
    expect(textProblems()).toEqual([]);
    await pass(1);
    await press("Start set");
    await logSet("set 4 Bench");
    // Done, it leads to the next Exercise again.
    expect(within(screen.getByTestId("next-station")).getByText("Row")).toBeTruthy();
  });

  it("is given up for the next Exercise, with nothing skipped", async () => {
    const { api, id } = await doneBench();
    await press("Extra set of Bench");
    await press("Change to Row");
    expect(within(screen.getByTestId("next-station")).getByText("Row")).toBeTruthy();
    expect(api.getSession(id)!.exercises.map((e) => e.status)).toEqual(["active", "active"]);
    await press("Whole plan");
    expectTexts("session-exercise-summary", ["3/3", "0/3"]);
  });

  it("is added from the last set, and comes right after it", async () => {
    await setup();
    expect(screen.queryByRole("button", { name: "Add set Bench" })).toBeNull();
    for (const n of [1, 2]) {
      await fill(n, "60", "8");
      await logSet(`set ${n} Bench`);
      await pass(1);
      await press("Start set");
    }
    await press("Add set Bench");
    expectPosition("Set 3 of 4");
    await logSet("set 3 Bench");
    expect(button(/^Extra set, set 4 of 4: Bench/)).toBeTruthy();
  });
});

describe("going back to the rest", () => {
  it("runs on with what was left of one ended early", async () => {
    const { api, id } = await setup();
    await logSet("set 1 Bench");
    const { rest } = api.getSession(id)!;
    await pass(20);
    await press("Start set");
    expect(api.getSession(id)!.rest).toBeNull();
    await pass(5);
    await press("Back to rest");
    expect(api.getSession(id)!.rest).toEqual(rest);
    expect(button("Undo set 1 Bench")).toBeTruthy();
  });

  it("rests again once the rest is over, and still tells of the set done", async () => {
    const { api, id } = await setup();
    expect(screen.queryByRole("button", { name: "Back to rest" })).toBeNull();
    await logSet("set 1 Bench");
    await pass(400);
    await pass(1);
    await press("Back to rest");
    const { rest } = api.getSession(id)!;
    expect(rest!.startedAt).toBeGreaterThan(START + 400_000);
    expect(rest!.endsAt - rest!.startedAt).toBe(api.getSession(id)!.exercises[0].prescription!.restSeconds * 1000);
    expect(button("Undo set 1 Bench")).toBeTruthy();
  });
});

describe("what the rest never leaves out", () => {
  it("offers another set of an Exercise nobody planned, also past as many as last time", async () => {
    const { api, id } = await setup({ freestyle: true, before: true });
    await act(async () => liveSessionOf(api, id).addExercise("Bench", { go: true }));
    for (const n of [1, 2, 3]) {
      if (n > 1) {
        await pass(1);
        await press("Start set");
      }
      await logSet(`set ${n} Bench`);
    }
    expect(screen.getByTestId("rest-timer")).toBeTruthy();
    expect(button("Extra set, set 4: Bench, 60 kg × 8 reps")).toBeTruthy();
    expect(button("Change to a new Exercise")).toBeTruthy();
    // Begun early, it is the fourth set, and not the end.
    await pass(1);
    await press("Start set");
    expect(button("Done, set 4 Bench")).toBeTruthy();
    await logSet("set 4 Bench");
    await press("Finish Session");
    // Extra set could follow, so it asks.
    expect(api.getSession(id)!.endedAt).toBeNull();
    await press("Finish now");
    expect(api.getSession(id)!.endedAt).not.toBeNull();
  });

  it("offers another set beside the Exercise that follows one nobody planned", async () => {
    const { api, id } = await setup({ freestyle: true });
    await act(async () => liveSessionOf(api, id).addExercise("Row", { go: true }));
    await fill(1, "40", "10", "Row");
    await logSet("set 1 Row");
    await act(async () => liveSessionOf(api, id).addExercise("Bench", { go: true }));
    await press("Extra set of Row");
    expect(button("Next set, set 2: Row, 40 kg × 10 reps")).toBeTruthy();
    expect(button("Next Exercise: Bench")).toBeTruthy();
  });

  it("asks for the reps of every set of a Superset's round", async () => {
    const { api, id } = await setup({ superset: true });
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    expect(screen.queryByTestId("rest-timer")).toBeNull();
    await fill(1, "40", "10", "Row");
    await logSet("set 1 Row");
    expect(screen.getAllByTestId("just-logged")).toHaveLength(2);
    await press("Decrease Reps done set 1 Bench");
    expect(logs(api, id)[0].amount).toBe(7);
    await press("Increase Reps done set 1 Row");
    expect(logs(api, id, 1)[0].amount).toBe(11);
    // The rest is the one of the round's last set.
    expect(screen.getAllByRole("button", { name: /^Undo/ })).toHaveLength(1);
    expect(textProblems()).toEqual([]);
  });

  it("goes on with an Exercise added once every planned set is done, and can still finish", async () => {
    const { api, id } = await setup();
    const set = {
      setType: "working",
      measure: "reps",
      amount: 8,
      loadKg: kg(60),
      rir: null,
    } as const;
    await act(async () => {
      const [bench, row] = api.getSession(id)!.exercises;
      api.addSessionExercise(id, "Row");
      for (const at of [1, 2, 3]) api.recordSetLog(row.id, set, START + at);
      for (const at of [4, 5]) api.recordSetLog(bench.id, set, START + at);
      sessionStoreOf(api).saved();
    });
    expect(screen.queryByRole("button", { name: "Finish Session" })).toBeNull();
    await logSet("set 3 Bench");
    expect(screen.getByTestId("next-station")).toBeTruthy();
    await press("More options");
    await press("Finish Session");
    await press("Finish now");
    expect(api.getSession(id)!.endedAt).not.toBeNull();
  });

  it("asks for both sides of a Superset's round that ends with a set of both", async () => {
    const { api, id } = await setup({ superset: true, unilateral: true, before: false });
    const [bench, row] = api.getSession(id)!.exercises;
    const set = {
      setType: "working",
      measure: "reps",
      amount: 8,
      loadKg: kg(60),
      rir: null,
    } as const;
    await act(async () => {
      api.recordSetLog(bench.id, { ...set, side: "left" }, START + 1);
      api.recordSetLog(bench.id, { ...set, side: "right" }, START + 2);
      api.recordSetLog(row.id, set, START + 3);
      api.setRest(id, { startedAt: START + 3, endsAt: START + 90_000, reason: null });
      sessionStoreOf(api).saved();
    });
    expect(screen.getAllByTestId("just-logged")).toHaveLength(3);
  });

  it("asks, after a round, for both sides of a unilateral Exercise and the set of the other", async () => {
    const { api, id } = await setup({ superset: true, unilateral: true, before: false });
    const [bench, row] = api.getSession(id)!.exercises;
    const set = { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null } as const;
    await act(async () => {
      api.recordSetLog(bench.id, { ...set, side: "left" }, START + 1);
      api.recordSetLog(bench.id, { ...set, side: "right" }, START + 2);
      api.recordSetLog(row.id, set, START + 3);
      api.recordSetLog(bench.id, { ...set, side: "left" }, START + 4);
      api.recordSetLog(bench.id, { ...set, side: "right" }, START + 5);
      api.recordSetLog(row.id, set, START + 6);
      api.setRest(id, { startedAt: START + 6, endsAt: START + 90_000, reason: null });
      sessionStoreOf(api).saved();
    });
    expect(screen.getAllByTestId("just-logged")).toHaveLength(3);
  });

  it.each(["a shared round", "a round it does alone"])(
    "offers Undo, and the whole card, only for the side that closed %s",
    async (which) => {
      const { api, id } = await setup({
        superset: true,
        unilateral: true,
        before: false,
      });
      await act(async () => {
        const [bench, row] = api.getSession(id)!.exercises;
        const set = {
          setType: "working",
          measure: "reps",
          amount: 8,
          loadKg: kg(60),
          rir: null,
        } as const;
        if (which === "a round it does alone") api.setPlannedSets(row.id, 1);
        api.recordSetLog(bench.id, { ...set, side: "left" }, START + 1);
        api.recordSetLog(bench.id, { ...set, side: "right" }, START + 2);
        api.recordSetLog(row.id, set, START + 3);
        if (which === "a round it does alone") {
          api.recordSetLog(bench.id, { ...set, side: "left" }, START + 4);
          api.recordSetLog(bench.id, { ...set, side: "right" }, START + 5);
        } else {
          // The round ends on the unilateral Exercise.
          api.recordSetLog(row.id, set, START + 4);
          api.recordSetLog(bench.id, { ...set, side: "left" }, START + 5);
          api.recordSetLog(bench.id, { ...set, side: "right" }, START + 6);
        }
        const last = which === "a round it does alone" ? START + 5 : START + 6;
        api.setRest(id, {
          startedAt: last,
          endsAt: START + 90_000,
          reason: null,
        });
        sessionStoreOf(api).saved();
      });
      const undos = screen.getAllByRole("button", { name: /^Undo/ });
      expect(undos).toHaveLength(1);
      expect(
        screen.getAllByRole("button", {
          name: /^Decrease Reps done .*Bench, left$/,
        }),
      ).toHaveLength(1);
      expect(
        screen.getAllByRole("button", {
          name: /^Decrease Reps done .*Bench, right$/,
        }),
      ).toHaveLength(1);
      await fireEvent.press(undos[0]);
      const sides = logs(api, id).map(({ side }) => side);
      expect(sides.filter((side) => side === "right")).toHaveLength(which === "a round it does alone" ? 1 : 1);
      expect(sides.at(-1)).toBe("left");
    },
  );

  it("asks only for its own set after a round one Exercise of a Superset does alone", async () => {
    const { api, id } = await setup({ superset: true, before: false });
    const [bench, row] = api.getSession(id)!.exercises;
    const set = { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null } as const;
    await act(async () => {
      api.setPlannedSets(row.id, 2);
      for (const [i, of] of [bench, row, bench, row, bench].entries()) api.recordSetLog(of.id, set, START + i + 1);
      api.setRest(id, { startedAt: START + 5, endsAt: START + 90_000, reason: null });
      sessionStoreOf(api).saved();
    });
    expect(screen.getAllByTestId("just-logged")).toHaveLength(1);
  });

  it("still asks about the set of an Exercise skipped in its rest, and shows the change", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await act(async () => {
      api.skipSessionExercise(api.getSession(id)!.exercises[0].id);
      sessionStoreOf(api).saved();
    });
    expect(within(screen.getByTestId("next-station")).getByText("Row")).toBeTruthy();
    await press("Decrease Reps done set 1 Bench");
    expect(logs(api, id)[0].amount).toBe(7);
  });

  it("leaves the running rest alone when warm-ups are put before the next Exercise", async () => {
    const { api, id } = await setup();
    for (const n of [1, 2, 3]) {
      if (n > 1) {
        await pass(1);
        await press("Start set");
      }
      await logSet(`set ${n} Bench`);
    }
    await fireEvent.changeText(await peekLoad("Row"), "60");
    const { rest } = api.getSession(id)!;
    await press("More options");
    await press("Warm-up Row");
    await press("Add warm-ups Row");
    expectPosition(/^Warm-up 1 of/);
    expect(logs(api, id, 1)).toEqual([]);
    expect(api.getSession(id)!.rest).toEqual(rest);
  });

  it("leads through the warm-ups one by one, each with a shorter rest, and then to the first set", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await press("Warm-ups Bench");
    const steps = screen.getAllByTestId("warm-up-suggestion").length;
    expect(steps).toBeGreaterThan(1);
    await press("Add warm-ups Bench");
    for (let n = 1; n <= steps; n++) {
      expectPosition(`Warm-up ${n} of ${steps}`);
      expect(screen.getByTestId("set-position")).toHaveTextContent(`Warm-up ${n}`);
      await logSet(`set ${n} Bench`);
      expect(screen.getByTestId("rest-caption")).toHaveTextContent("Shorter rest: warm-up");
      await pass(1);
      await press("Start set");
    }
    expectPosition("Set 1 of 3");
    expect(load(steps + 1)).toHaveDisplayValue("60");
    expect(logs(api, id).map(({ setType }) => setType)).toEqual(Array.from({ length: steps }, () => "warm-up"));
  });

  it("goes on to the first set once the warm-ups are skipped", async () => {
    await setup();
    await fill(1, "60", "8");
    await press("Warm-ups Bench");
    await press("Add warm-ups Bench");
    await press("Warm-ups Bench");
    await press("Skip warm-ups Bench");
    expectPosition("Set 1 of 3");
    await logSet("set 1 Bench");
    await press("Start set");
    expect(screen.queryByRole("button", { name: "Warm-ups Bench" })).toBeNull();
  });

  it("stays with the warm-ups begun of one in a Superset", async () => {
    await setup({ superset: true });
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Row");
    await fireEvent.changeText(load(1, "Row"), "40");
    await press("Warm-ups Row");
    await press("Add warm-ups Row");
    expectPosition(/^Warm-up 1 of/);
    await logSet("set 1 Row");
    await fireEvent.press(screen.getByTestId("rest-next"));
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Row");
    expectPosition(/^Warm-up 2 of/);
  });

  it("goes from a warm-up of an Exercise nobody planned to its next one, and does not offer to finish", async () => {
    const { api, id } = await setup({ freestyle: true });
    await act(async () => liveSessionOf(api, id).addExercise("Bench", { go: true }));
    await fill(1, "60", "8");
    await press("Warm-ups Bench");
    await press("Add warm-ups Bench");
    await logSet("set 1 Bench");
    // One way on, and not another set beside another Exercise.
    expect(screen.queryByTestId("rest-other-exercise")).toBeNull();
    await pass(1);
    await press("Start set");
    expectPosition(/^Warm-up 2 of/);
    expect(screen.queryByRole("button", { name: "Finish Session" })).toBeNull();
  });

  it("asks at the end about the set logged last, not the one a rest followed", async () => {
    const { api, id } = await setup({ superset: true });
    const [bench, row] = api.getSession(id)!.exercises;
    const set = {
      setType: "working",
      measure: "reps",
      amount: 8,
      loadKg: kg(60),
      rir: null,
    } as const;
    await act(async () => {
      for (const at of [1, 2, 3]) api.recordSetLog(row.id, set, START + at);
      for (const at of [4, 5]) api.recordSetLog(bench.id, set, START + at);
      api.setRest(id, { startedAt: START + 3, endsAt: START + 4, reason: null });
      sessionStoreOf(api).saved();
    });
    await pass(1);
    await logSet("set 3 Bench");
    expect(button("Undo set 3 Bench")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Undo.*Row/ })).toBeNull();
  });

  it("pauses once for a double tap", async () => {
    const { api, id } = await setup();
    await logSet("set 1 Bench");
    await pass(1);
    await press("Pause rest");
    await press("Continue rest");
    expect(api.getSession(id)!.rest!.pausedAt).toBeDefined();
  });

  it("finishes from the extra set nobody planned, once for a double tap", async () => {
    const { api, id } = await setup({ freestyle: true, before: true });
    await act(async () => liveSessionOf(api, id).addExercise("Bench", { go: true }));
    for (const n of [1, 2, 3]) {
      if (n > 1) {
        await pass(1);
        await press("Start set");
      }
      expect(screen.queryByRole("button", { name: "Finish Session" })).toBeNull();
      await logSet(`set ${n} Bench`);
    }
    await pass(400);
    expect(button("Done, set 4 Bench")).toBeTruthy();
    await press("Finish Session");
    expect(screen.getByText("Finish Session?")).toBeTruthy();
    const finish = button("Finish now");
    await fireEvent.press(finish);
    await fireEvent.press(finish);
    expect(api.getSession(id)!.endedAt).not.toBeNull();
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  });

  it("offers to finish on every set past those expected of an Exercise nobody planned", async () => {
    const { api, id } = await setup({ freestyle: true });
    await act(async () => liveSessionOf(api, id).addExercise("Bench", { go: true }));
    const finish = () => screen.queryByRole("button", { name: "Finish Session" });
    await fill(1, "60", "8");
    expect(finish()).toBeNull();
    for (const n of [1, 2, 3]) {
      expect(finish()).toBeNull();
      await logSet(`set ${n} Bench`);
      await pass(1);
      await press("Start set");
    }
    expect(button("Done, set 4 Bench")).toBeTruthy();
    expect(finish()).not.toBeNull();
  });

  it("offers no more of an Exercise once the one done after it is skipped", async () => {
    const { api, id } = await setup({ freestyle: true, before: true });
    await act(async () => liveSessionOf(api, id).addExercise("Bench", { go: true }));
    const set = {
      setType: "working",
      measure: "reps",
      amount: 8,
      loadKg: kg(60),
      rir: null,
    } as const;
    await act(async () => {
      const [bench] = api.getSession(id)!.exercises;
      for (const at of [1, 2, 3]) api.recordSetLog(bench.id, set, START + at);
      liveSessionOf(api, id).addExercise("Row", { go: true });
    });
    await fill(1, "40", "10", "Row");
    await logSet("set 1 Row");
    await act(async () => {
      api.skipSessionExercise(api.getSession(id)!.exercises[1].id);
      sessionStoreOf(api).saved();
    });
    expect(screen.getByText("Nothing left to do")).toBeTruthy();
  });

  it("keeps the field being typed into as the rest runs out", async () => {
    await setup();
    await logSet("set 1 Bench");
    await press(/^Next set, set 2 of 3/);
    const field = load(2);
    await pass(200);
    expect(button("Done, set 2 Bench")).toBeTruthy();
    expect(load(2)).toBe(field);
  });
});

describe("the whole plan", () => {
  it("shows how far each Exercise is, and which is being done", async () => {
    await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await press("Whole plan");
    expectTexts("session-exercise-summary", ["1/3", "0/3"]);
    expect(screen.getByLabelText("1 of 3 sets")).toBeTruthy();
    const current = within(screen.getByTestId("current-exercise"));
    expect(current.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
    expect(textProblems()).toEqual([]);
  });

  it("counts the usual number of sets for an Exercise nobody planned", async () => {
    const { api, id } = await setup({ freestyle: true });
    await act(async () => liveSessionOf(api, id).addExercise("Bench", { go: true }));
    await press("Whole plan");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
    expectTexts("session-exercise-summary", ["0/3"]);
  });

  it("goes back to the player from the Exercise on show there, and from its rest", async () => {
    await setup();
    await logSet("set 1 Bench");
    await press("Whole plan");
    await press("Back to Bench");
    expect(screen.getByTestId("player")).toBeTruthy();
    await press("Whole plan");
    await fireEvent.press(screen.getByTestId("rest-timer"));
    expect(screen.getByTestId("player")).toBeTruthy();
    // Another Exercise's name still opens its sets.
    await press("Whole plan");
    await press("Show sets Row");
    expect(screen.queryByTestId("player")).toBeNull();
  });

  it("takes any set back or away, planned ones too", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await press("Whole plan");
    await press(/^Logged set 1 Bench/);
    expect(api.getSession(id)!.exercises[0].setLogs).toEqual([]);
    // Its rest goes with it, and its numbers stay to be put right.
    expect(api.getSession(id)!.rest).toBeNull();
    expect(load(1)).toHaveDisplayValue("60");
    await press("Undo");
    expect(api.getSession(id)!.exercises[0].setLogs).toMatchObject([{ loadKg: 60, amount: 8 }]);
    await press("Options set 3 Bench");
    await press("Remove set 3 Bench");
    expect(api.getSession(id)!.exercises[0].prescription!.sets).toBe(2);
    expectTexts("session-exercise-summary", ["1/2", "0/3"]);
    // The last one planned is not taken away: the Exercise is skipped.
    await press("Options set 2 Bench");
    await press("Remove set 2 Bench");
    expectTexts("session-exercise-summary", ["1/1", "0/3"]);
  });

  it("keeps an Exercise skipped as one line at the end, from which it is brought back", async () => {
    const { api, id } = await setup();
    await press("More options");
    await press("Skip Bench");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Row");
    await press("Whole plan");
    expectTexts("session-exercise-name", ["Row"]);
    expect(within(screen.getByTestId("not-performed")).getByText("Skipped")).toBeTruthy();
    expect(textProblems()).toEqual([]);
    await press("Bring back Bench");
    expect(screen.queryByTestId("not-performed")).toBeNull();
    expectTexts("session-exercise-name", ["Bench", "Row"]);
    expect(api.getSession(id)!.exercises.map((e) => e.status)).toEqual(["active", "active"]);
  });

  it("opens over the player, and picks the Exercise to do next", async () => {
    await setup();
    await press("Whole plan");
    const [bench, row, ...others] = screen.getAllByTestId("session-exercise-name");
    expect(bench).toHaveTextContent("Bench");
    expect(row).toHaveTextContent("Row");
    expect(others).toEqual([]);
    // Only the sets of the Exercise being done are shown until another is opened.
    expect(screen.queryByLabelText("Load (kg) set 1 Row")).toBeNull();
    await press("Show sets Row");
    expect(load(1, "Row")).toBeTruthy();
    await press("Do Row now");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Row");
    expectPosition("Set 1 of 3");
  });

  it("keeps sets logged out of order where the plan showed them", async () => {
    const { api, id } = await setup();
    await press("Whole plan");
    await fill(1, "60", "8");
    await fill(2, "70", "5");
    await press("Log set 2 Bench");
    await press("Close plan");
    await pass(1);
    await press("Start set");
    await logSet("set 1 Bench");
    expect(logs(api, id).map((log) => log.loadKg)).toEqual([60, 70]);
  });

  it("is closed again without a change", async () => {
    await setup();
    await press("Whole plan");
    await press("Close plan");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
  });

  it("is a swipe up away, and the rest of the app a swipe down", async () => {
    await setup();
    await swipe(-40);
    await swipe(40);
    expect(mockRouter.back).not.toHaveBeenCalled();
    await swipe(120);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    await swipe(-120);
    expect(button("Close plan")).toBeTruthy();
  });
});

describe("what the reps left say of the next set", () => {
  const answer = (rir: number) => fireEvent.press(screen.getByRole("radio", { name: `RIR ${rir} set 1 Bench` }));

  it("offers more weight after an easy set, and puts it into every set left", async () => {
    await setup();
    await fill(1, "60", "15");
    await logSet("set 1 Bench");
    expect(screen.queryByTestId("set-guidance")).toBeNull();
    await answer(4);
    expect(screen.getByTestId("set-guidance")).toHaveTextContent("Light for you.");
    await press("Use 62.5 kg after set 1 Bench");
    expect(screen.queryByRole("button", { name: /^Use / })).toBeNull();
    expect(textProblems()).toEqual([]);
    await pass(1);
    await press("Start set");
    expect(load(2)).toHaveDisplayValue("62.5");
    await logSet("set 2 Bench");
    await pass(1);
    await press("Start set");
    expect(load(3)).toHaveDisplayValue("62.5");
  });

  it("offers less weight after a set that fell short, and leaves the plan alone until told", async () => {
    await setup();
    await fill(1, "60", "4");
    await logSet("set 1 Bench");
    await answer(0);
    expect(screen.getByTestId("set-guidance")).toHaveTextContent("Heavy for you.");
    await pass(1);
    await press("Start set");
    expect(load(2)).toHaveDisplayValue("60");
  });

  it("offers more reps inside the range, and says when a set was right", async () => {
    await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await answer(4);
    expect(screen.getByTestId("set-guidance")).toHaveTextContent("You had more in you.");
    await answer(1);
    expect(screen.getByTestId("set-guidance")).toHaveTextContent("Hard enough. Do the same again.");
  });

  it("leaves the countdown readable on a short phone", async () => {
    Dimensions.set({ window: { width: 320, height: 640, scale: 2, fontScale: 1 } });
    await setup();
    await fill(1, "65", "8");
    await logSet("set 1 Bench");
    expect(screen.getByTestId("set-personal-record")).toBeTruthy();
    await answer(4);
    expect(screen.getByTestId("set-guidance")).toBeTruthy();
    const countdownIn = async (height: number) => {
      await fireEvent(screen.getByTestId("rest-room"), "layout", {
        nativeEvent: { layout: { height } },
      });
      return StyleSheet.flatten(within(screen.getByTestId("rest-timer")).getByText("m").props.style).fontSize / 0.36;
    };
    expect(await countdownIn(300)).toBeCloseTo(112);
    expect(await countdownIn(100)).toBeLessThan(100);
    expect(await countdownIn(100)).toBeGreaterThan(60);
    expect(await countdownIn(10)).toBeCloseTo(40);
  });
});

describe("while the clocks run", () => {
  it("keeps the countdown in one size and place", async () => {
    await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    const drawn = () => {
      const { minWidth, fontSize } = StyleSheet.flatten(within(screen.getByTestId("rest-timer")).getAllByText(/^\d+$/).at(-1)!.props.style);
      return { minWidth, fontSize };
    };
    const first = drawn();
    for (const seconds of [31, 60, 45]) {
      await pass(seconds);
      expect(drawn()).toEqual(first);
    }
  });

  it("fills up a single digit beside the minutes, and gives the last ones their own room", async () => {
    const { api, id } = await setup();
    await logSet("set 1 Bench");
    const { rest } = api.getSession(id)!;
    const digits = () => within(screen.getByTestId("rest-timer")).getAllByText(/^\d+$/).at(-1)!;
    const whole = (rest!.endsAt - rest!.startedAt) / 1000;
    await pass(whole - 65);
    expect(digits()).toHaveTextContent("05");
    await pass(60);
    expect(digits()).toHaveTextContent("5");
    const { minWidth, fontSize } = StyleSheet.flatten(digits().props.style);
    expect(Number(minWidth) / Number(fontSize)).toBeCloseTo(0.6);
  });
});

describe("with animations left out", () => {
  it("changes from the set to the rest and back all the same", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    const timing = jest.spyOn(Animated, "timing");
    const { api, id } = await setup();
    await fill(1, "60", "8");
    timing.mockClear();
    await logSet("set 1 Bench");
    expect(screen.getByTestId("rest-timer")).toBeTruthy();
    // Only the fill still moves, which is the rest itself.
    const { rest } = api.getSession(id)!;
    const whole = rest!.endsAt - rest!.startedAt;
    for (const [, { duration }] of timing.mock.calls.slice(-1)) expect([0, whole]).toContain(duration);
    await pass(whole / 1000);
    expectPosition("Set 2 of 3");
  });
});

describe("the end", () => {
  it("is asked about while there are sets left", async () => {
    const { api, id } = await setup();
    await logSet("set 1 Bench");
    await press("More options");
    await press("Finish Session");
    expect(screen.getByText("Finish with 5 sets left?")).toBeTruthy();
    expect(api.getSession(id)!.endedAt).toBeNull();
    await press("Finish now");
    expect(api.getSession(id)!.endedAt).toBe(START + 1000);
  });

  it("offers to discard a Session with nothing logged, which would count as a day trained", async () => {
    const { api, id } = await setup();
    await press("More options");
    await press("Finish Session");
    expect(screen.getByText("Nothing logged yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Finish now" })).toBeNull();
    await press("Discard Session");
    expect(api.getSession(id)).toBeNull();
    expect(screen.queryByTestId("player")).toBeNull();
  });

  it("is one press once every set is logged, which says how much more it was than last time", async () => {
    const { api, id } = await setup({ done: true });
    expect(screen.getByText("All sets logged")).toBeTruthy();
    expect(screen.getByText(/^6 sets · \+60 kg/)).toBeTruthy();
    expect(textProblems()).toEqual([]);
    await press("Finish Session");
    expect(api.getSession(id)!.endedAt).toBe(START);
  });

  it("still asks about the last set, once every set is logged", async () => {
    const { api, id } = await setup({ done: true });
    const row = api.getSession(id)!.exercises[1];
    await act(async () => liveSessionOf(api, id).undoSet(row, row.setLogs[2]));
    await logSet("set 3 Row");
    expect(screen.getByText("All sets logged")).toBeTruthy();
    await press("Decrease Reps done set 3 Row");
    expect(logs(api, id, 1)[2].amount).toBe(7);
    await press("Undo set 3 Row");
    expectPosition("Set 3 of 3");
  });

  it("tells by the color of its time how the Session is getting on, and why when it is pressed", async () => {
    const { api, id } = await setup();
    // 6 sets of 42 s, 5 rests of 2m 30s and 2 minutes to set up come to about 19 minutes.
    await press("Push A, Session time 0 seconds");
    expect(screen.getByText("Log a set to see the pace.")).toBeTruthy();
    await press("Close");
    await logSet("set 1 Bench");
    await pass(60);
    await press(/^Push A, Session time 1 minute, on pace/);
    expect(screen.getByText(/^5 sets left, about/)).toBeTruthy();
    expect(textProblems()).toEqual([]);
    await press("Close");
    await pass(12 * 60);
    expect(button(/^Push A, Session time 13 minutes, taking long/)).toBeTruthy();
    await press(/^Push A, Session time/);
    expect(screen.getByText(/over\. Shorter rests/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "1h expected" }));
    expect(api.getSession(id)!.expectedMinutes).toBe(60);
    expect(screen.getByText("It ends about when expected.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Expected length by the sets" }));
    expect(api.getSession(id)!.expectedMinutes).toBeNull();
  });

  it("starts empty when freestyle, with the way to the first Exercise", async () => {
    await setup({ freestyle: true });
    expect(screen.getByText("No Exercises yet")).toBeTruthy();
    await press("Add Exercise");
    expect(mockRouter.push).toHaveBeenCalledWith(expect.objectContaining({ pathname: "/sessions/[id]/add-exercise" }));
    expect(textProblems()).toEqual([]);
  });
});

describe("removing an Exercise from the player", () => {
  const remove = async () => {
    await press("More options");
    await press(/^Remove /);
  };
  const exercises = (api: AppDataApi, id: string) => api.getSession(id)!.exercises.map((e) => e.exerciseId);

  it("has Remove last in the ⋮, and takes one with no sets out at once, on to the next, with Undo", async () => {
    const { api, id } = await setup();
    await press("More options");
    const rows = screen.getAllByRole("button").map((row) => row.props.accessibilityLabel as string);
    expect(rows.indexOf("Remove Bench")).toBeGreaterThan(rows.indexOf("Report a bug"));
    await press("Remove Bench");
    expect(exercises(api, id)).toEqual(["Row"]);
    expect(load(1, "Row")).toBeTruthy();
    expect(screen.getByText("Removed Bench")).toBeTruthy();
    await press("Undo");
    expect(exercises(api, id)).toEqual(["Bench", "Row"]);
    expect(load(1, "Bench")).toBeTruthy();
  });

  it("says how many sets go with it, and does nothing until that is confirmed", async () => {
    const { api, id } = await setup();
    await logSet("set 1 Bench");
    await remove();
    expect(screen.getByText("1 set is deleted with it.")).toBeTruthy();
    expect(exercises(api, id)).toEqual(["Bench", "Row"]);
    await press("Keep Bench");
    expect(exercises(api, id)).toEqual(["Bench", "Row"]);
    expect(logs(api, id)).toHaveLength(1);
    await remove();
    await press("Remove Bench");
    expect(exercises(api, id)).toEqual(["Row"]);
    // Its rest went with it: the next set is on show, not a countdown.
    expect(load(1, "Row")).toBeTruthy();
    expect(api.getSession(id)!.rest).toBeNull();
    await press("Undo");
    expect(logs(api, id).map((l) => l.amount)).toEqual([8]);
    expect(exercises(api, id)).toEqual(["Bench", "Row"]);
  });

  it("removes the Exercise asked about, also where another is on show by the time it is confirmed", async () => {
    const { api, id } = await setup();
    await logSet("set 1 Bench");
    await remove();
    const live = liveSessionOf(api, id);
    await act(async () => live.turnTo(live.read().session.exercises[1].id));
    await press("Remove Bench");
    expect(exercises(api, id)).toEqual(["Row"]);
  });

  it("offers Undo for the usual moment", async () => {
    await setup();
    await remove();
    await pass(7);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("leaves No Exercises yet after the only one, which Undo brings back", async () => {
    const { api, id } = await setup();
    await remove();
    await remove();
    expect(exercises(api, id)).toEqual([]);
    expect(screen.getByText("No Exercises yet")).toBeTruthy();
    await press("Undo");
    expect(exercises(api, id)).toEqual(["Row"]);
  });
});

describe("a removal waiting to be taken back", () => {
  const exercises = (api: AppDataApi, id: string) => api.getSession(id)!.exercises.map((e) => e.exerciseId);
  const offered = (message: string) => screen.queryByText(message) !== null;
  /** The Undo beside `message`. */
  const undo = (message: string) =>
    fireEvent.press(
      within(screen.getAllByTestId("snackbar").find((bar) => within(bar).queryByText(message) !== null)!).getByRole("button", {
        name: "Undo",
      }),
    );
  const removeInPlayer = async () => {
    await press("More options");
    await press(/^Remove /);
  };
  const removeInPlan = async (name: string) => {
    await press(`Options ${name}`);
    await press(`Remove ${name}`);
  };

  it("is still offered in the plan after the player that removed it is gone", async () => {
    const { api, id } = await setup();
    await removeInPlayer();
    await press("Whole plan");
    await undo("Removed Bench");
    expect(exercises(api, id)).toEqual(["Bench", "Row"]);
  });

  it("is still offered in the player after the plan that removed it is closed", async () => {
    const { api, id } = await setup();
    await press("Whole plan");
    await removeInPlan("Bench");
    await press("Close plan");
    await undo("Removed Bench");
    expect(exercises(api, id)).toEqual(["Bench", "Row"]);
  });

  it("is kept beside a set logged in the player, and ends after its own six seconds", async () => {
    const { api, id } = await setup({ superset: true });
    await removeInPlayer();
    await pass(2);
    await logSet("set 1 Row");
    expect(offered("Removed Bench")).toBe(true);
    await pass(4);
    expect(offered("Removed Bench")).toBe(false);
    expect(exercises(api, id)).toEqual(["Row"]);
  });

  it("is kept beside a set taken back or deleted in the plan", async () => {
    const { api, id } = await setup();
    await logSet("set 1 Bench");
    await press("Whole plan");
    await removeInPlan("Row");
    await press(/^Logged set 1 Bench/);
    expect(offered("Set to log again")).toBe(true);
    await undo("Set to log again");
    expect(offered("Removed Row")).toBe(true);
    await press("Options set 1 Bench");
    await press("Delete set 1 Bench");
    expect(offered("Set deleted")).toBe(true);
    await undo("Removed Row");
    expect(exercises(api, id)).toEqual(["Bench", "Row"]);
    expect(offered("Set deleted")).toBe(true);
  });

  it("is kept beside a skip, and hides what can no longer be taken back of the Exercise it removed", async () => {
    const { api, id } = await setup();
    await logSet("set 1 Bench");
    await press("Whole plan");
    await press(/^Logged set 1 Bench/);
    await removeInPlan("Bench");
    expect(offered("Set to log again")).toBe(false);
    await undo("Removed Bench");
    expect(offered("Set to log again")).toBe(true);
    await press("Close plan");
    await removeInPlayer();
    await press("More options");
    await press("Skip Row");
    expect(offered("Skipped Row")).toBe(true);
    expect(offered("Removed Bench")).toBe(true);
    await undo("Removed Bench");
    expect(exercises(api, id)).toEqual(["Bench", "Row"]);
  });

  it("says No Exercises yet, not Cardio logged, where a swapped-in Exercise was the only one left", async () => {
    const { api, id } = await setup();
    const live = liveSessionOf(api, id);
    await act(async () => {
      live.remove(live.read().session.exercises[1]);
      live.swap(live.read().session.exercises[0].id, "Row", { updateWorkoutTemplate: false });
    });
    await removeInPlayer();
    expect(screen.getByText("No Exercises yet")).toBeTruthy();
    expect(screen.queryByText("Cardio logged")).toBeNull();
    expect(button("Add Exercise")).toBeTruthy();
  });
});
