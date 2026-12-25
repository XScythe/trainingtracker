import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { Dimensions, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { LiveSession } from "../src/components/session/LiveSession";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";

// The live Session as a player: the set to do, the rest that follows it by itself, and the way to the whole plan.

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true };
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
  jest.useRealTimers();
  Dimensions.set(dimensions);
});

const pass = (seconds: number) => act(async () => void (await jest.advanceTimersByTimeAsync(seconds * 1000)));

/** Push A with three sets of Bench and of Row; Bench was done last week, 60 kg × 8 each time. */
const setup = async ({ freestyle = false, done = false }: { freestyle?: boolean; done?: boolean } = {}) => {
  const api = createAppDataApi(openTestDatabase(), [exercise("Bench", "barbell"), exercise("Row", "dumbbell")]);
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("commercial"));
  const program = api.createProgram({ name: "Push Pull", goalProfile: "Hypertrophy" });
  const push = api.addWorkoutTemplate(program.id, "Push A");
  for (const id of ["Bench", "Row"]) api.addExerciseSlot(push.id, id);
  if (!freestyle) {
    jest.setSystemTime(START - 7 * 86_400_000);
    const before = api.startSession({ workoutTemplateId: push.id });
    for (let i = 0; i < 3; i++) {
      api.recordSetLog(before.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
    }
    api.finishSession(before.id);
    jest.setSystemTime(START);
  }
  const session = api.startSession(freestyle ? {} : { workoutTemplateId: push.id });
  const set = { setType: "working", measure: "reps", amount: 8, loadKg: kg(62.5), rir: null } as const;
  if (done) for (const { id } of session.exercises) for (let i = 0; i < 3; i++) api.recordSetLog(id, set);
  await render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 24, right: 0, bottom: 16, left: 0 } }}
    >
      <AppDataProvider api={api}>
        <LiveSession sessionId={session.id} />
      </AppDataProvider>
    </SafeAreaProvider>,
  );
  return { api, id: session.id };
};

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.press(button(name));
const load = (set: number, name = "Bench") => screen.getByLabelText(`Load (kg) set ${set} ${name}`);
const reps = (set: number, name = "Bench") => screen.getByLabelText(`Reps set ${set} ${name}`);
const fill = async (set: number, loadText: string, repsText: string) => {
  await fireEvent.changeText(load(set), loadText);
  await fireEvent.changeText(reps(set), repsText);
};
const logs = (api: AppDataApi, id: string, at = 0) => api.getSession(id)!.exercises[at].setLogs;
/** Longer than a double tap. */
const logSet = async (name: string) => {
  await pass(1);
  await press(`Log ${name}`);
};

describe("the set to do", () => {
  it("fills the screen, with last time's set and how this one stands against it", async () => {
    await setup();
    await fill(1, "60", "8");
    expect(screen.getByTestId("set-position")).toHaveTextContent("Set 1 of 3");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
    expect(screen.getByTestId("previous-set")).toHaveTextContent(/Last time 60 × 8/);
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

  it("cannot be logged without a number", async () => {
    await setup();
    await fireEvent.changeText(reps(1), "");
    expect(button("Log set 1 Bench")).toBeDisabled();
  });
});

describe("the rest", () => {
  it("opens once a set is logged, counts down, and gives way to the next set when it is over", async () => {
    const { api, id } = await setup();
    await fill(1, "62.5", "8");
    await logSet("set 1 Bench");
    expect(logs(api, id)).toHaveLength(1);
    const { rest } = api.getSession(id)!;
    const seconds = (rest!.endsAt - rest!.startedAt) / 1000;
    expect(screen.getByLabelText(/^Rest \d+ minutes?( \d+ seconds?)?$/)).toBeTruthy();
    expect(screen.getByTestId("set-comparison")).toHaveTextContent("+2.5 kg on last time");
    expect(button(/^Next, set 2 of 3: Bench/)).toBeTruthy();
    expect(textProblems()).toEqual([]);

    await pass(seconds);
    expect(screen.getByTestId("set-position")).toHaveTextContent("Set 2 of 3");
    await pass(5);
    expect(screen.getByTestId("rest-chip")).toHaveAccessibleName("Rest over for 5 seconds");
  });

  it("is made longer and shorter, and ended by starting the set", async () => {
    const { api, id } = await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    const before = api.getSession(id)!.rest!.endsAt;
    await press("Add 15 seconds");
    await press("Add 15 seconds");
    await press("Subtract 15 seconds");
    expect(api.getSession(id)!.rest!.endsAt).toBe(before + 15_000);
    await pass(1);
    await press("Start set");
    expect(api.getSession(id)!.rest).toBeNull();
    expect(screen.getByTestId("set-position")).toHaveTextContent("Set 2 of 3");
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
    await press(/^Next, set 2 of 3/);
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
    await press("Log set 2 Bench");
    expect(logs(api, id)).toHaveLength(1);
    await logSet("set 2 Bench");
    expect(logs(api, id)).toHaveLength(2);
  });

  it("runs on while the next set is looked at, and is gone back to", async () => {
    await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await press(/^Next, set 2 of 3/);
    await fireEvent.changeText(load(2), "65");
    await press(/^Rest \d+ minutes?( \d+ seconds?)?$/);
    expect(button(/^Next, set 2 of 3: Bench, 65 kg × 9 reps$/)).toBeTruthy();
  });

  it("says a Personal Record at once", async () => {
    await setup();
    await fill(1, "80", "8");
    await logSet("set 1 Bench");
    expect(screen.getByTestId("set-personal-record")).toHaveTextContent(/^Personal Record\. /);
  });
});

describe("the whole plan", () => {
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
    expect(screen.getByTestId("set-position")).toHaveTextContent("Set 1 of 3");
  });

  it("keeps sets logged out of order where the plan showed them", async () => {
    const { api, id } = await setup();
    await press("Whole plan");
    await fill(1, "60", "8");
    await fill(2, "70", "5");
    await press("Log set 2 Bench");
    await press("Close plan");
    await press(/^Next, /);
    await logSet("set 1 Bench");
    expect(logs(api, id).map((log) => log.loadKg)).toEqual([60, 70]);
  });

  it("is closed again without a change", async () => {
    await setup();
    await press("Whole plan");
    await press("Close plan");
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
  });

  /** A finger moved over the player by `dy`, as Android reports it. */
  const swipe = async (dy: number) => {
    const at = (pageY: number) => ({ nativeEvent: { pageX: 100, pageY } });
    const player = screen.getByTestId("player");
    await fireEvent(player, "startShouldSetResponderCapture", at(300));
    await fireEvent(player, "responderRelease", at(300 + dy));
  };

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
    expect(screen.getByTestId("set-guidance")).toHaveTextContent("Light for you. Next set: 62.5 kg.");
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
    expect(screen.getByTestId("set-guidance")).toHaveTextContent("Heavy for you. Next set: 57.5 kg.");
    await pass(1);
    await press("Start set");
    expect(load(2)).toHaveDisplayValue("60");
  });

  it("offers more reps inside the range, and says when a set was right", async () => {
    await setup();
    await fill(1, "60", "8");
    await logSet("set 1 Bench");
    await answer(4);
    expect(screen.getByTestId("set-guidance")).toHaveTextContent(/^You had more in you\. Next set: \d+ reps\.$/);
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
    expect(screen.queryByTestId("set-personal-record")).toBeNull();
    const countdownIn = async (height: number) => {
      await fireEvent(screen.getByTestId("rest-room"), "layout", { nativeEvent: { layout: { height } } });
      return StyleSheet.flatten(within(screen.getByTestId("rest-timer")).getByText("m").props.style).fontSize / 0.36;
    };
    expect(await countdownIn(300)).toBeCloseTo(112);
    expect(await countdownIn(100)).toBeLessThan(100);
    expect(await countdownIn(100)).toBeGreaterThan(60);
    expect(await countdownIn(10)).toBeCloseTo(40);
  });
});

describe("the end", () => {
  it("is asked about while there are sets left", async () => {
    const { api, id } = await setup();
    await press("More options");
    await press("Finish Session");
    expect(screen.getByText("Finish with 6 sets left?")).toBeTruthy();
    expect(api.getSession(id)!.endedAt).toBeNull();
    await press("Finish now");
    expect(api.getSession(id)!.endedAt).toBe(START);
  });

  it("is one press once every set is logged, which says how much more it was than last time", async () => {
    const { api, id } = await setup({ done: true });
    expect(screen.getByText("All sets logged")).toBeTruthy();
    expect(screen.getByText(/^6 sets · \+60 kg/)).toBeTruthy();
    expect(textProblems()).toEqual([]);
    await press("Finish Session");
    expect(api.getSession(id)!.endedAt).toBe(START);
  });

  it("starts empty when freestyle, with the way to the first Exercise", async () => {
    await setup({ freestyle: true });
    expect(screen.getByText("No Exercises yet")).toBeTruthy();
    await press("Add Exercise");
    expect(mockRouter.push).toHaveBeenCalledWith(expect.objectContaining({ pathname: "/sessions/[id]/add-exercise" }));
    expect(textProblems()).toEqual([]);
  });
});
