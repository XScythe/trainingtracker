import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { DeviceEventEmitter, Dimensions } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { LiveSession } from "../src/components/session/LiveSession";
import { liveSessionOf } from "../src/components/session/liveSessionModule";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { kg, km } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";

// The set screen of a Superset: both Exercises as halves over one ✓.

jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true }),
  useNavigation: () => ({ isFocused: () => true }),
  useSegments: () => [],
  useGlobalSearchParams: () => ({}),
}));
jest.mock("expo-haptics", () => ({
  impactAsync: async () => undefined,
  selectionAsync: async () => undefined,
  ImpactFeedbackStyle: { Light: "light" },
}));

interface Member {
  name: string;
  sets?: number;
  loadType?: LoadType;
  unilateral?: boolean;
  load?: number;
  amount?: number;
}

const exercise = ({ name, loadType = "external", unilateral = false }: Member): BundledExercise => ({
  id: name,
  name,
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType,
  unilateral,
  cues: [],
});

const START = new Date(2026, 2, 11, 12).getTime();
const dimensions = Dimensions.get("window");
beforeEach(() => void jest.useFakeTimers({ now: START }));
afterEach(() => {
  jest.useRealTimers();
  Dimensions.set({ window: dimensions });
});

const pass = (seconds: number) => act(async () => void (await jest.advanceTimersByTimeAsync(seconds * 1000)));

const PAIR: Member[] = [
  { name: "Bench", load: 60, amount: 8 },
  { name: "Row", load: 50, amount: 10 },
];

/** A Superset of `members`, done last week with their `load` and `amount`, and begun again now. */
const setup = async (members: readonly Member[] = PAIR, { tall = false } = {}) => {
  Dimensions.set({ window: { width: 320, height: tall ? 900 : 640, scale: 2, fontScale: 1 } });
  const api = createAppDataApi(openTestDatabase(), members.map(exercise));
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("commercial"));
  api.setRestSettings({ ...api.getRestSettings(), adaptRest: false });
  const program = api.createProgram({ name: "Push Pull", goalProfile: "Hypertrophy" });
  const push = api.addWorkoutTemplate(program.id, "Push A");
  const slots = members.map(({ name, sets = 3 }) => {
    const slot = api.addExerciseSlot(push.id, name);
    api.updateSetPrescription(slot.id, { ...slot, sets });
    return slot.id;
  });
  api.groupSuperset(push.id, slots);
  jest.setSystemTime(START - 7 * 86_400_000);
  const before = api.startSession({ workoutTemplateId: push.id });
  for (const [i, { sets = 3, loadType = "external", unilateral, load = 60, amount = 8 }] of members.entries()) {
    const measure = loadType === "time" ? ("seconds" as const) : loadType === "distance" ? ("km" as const) : ("reps" as const);
    for (let set = 0; set < sets; set++) {
      for (const side of unilateral ? (["left", "right"] as const) : [null]) {
        const counted = measure === "km" ? { measure, amount: km(amount) } : { measure, amount };
        const loadKg = loadType === "external" || loadType === "assisted" ? kg(load) : null;
        api.recordSetLog(before.exercises[i].id, { setType: "working", ...counted, loadKg, rir: null, side });
      }
    }
  }
  api.finishSession(before.id);
  jest.setSystemTime(START);
  const session = api.startSession({ workoutTemplateId: push.id });
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 320, height: tall ? 900 : 640 },
        insets: { top: 24, right: 0, bottom: 16, left: 0 },
      }}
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
const field = (label: "Reps" | "Load (kg)", set: number, name: string) => screen.getByLabelText(`${label} set ${set} ${name}`);
const done = (set: number, name: string) => button(`Done, set ${set} ${name}`);
const logDone = async (set: number, name: string) => {
  await pass(1);
  await fireEvent.press(done(set, name));
};
const logged = (api: AppDataApi, id: string) =>
  api.getSession(id)!.exercises.map(({ exerciseName, setLogs }) => `${exerciseName}:${setLogs.length}`);
/** The half or line of an Exercise, by its place in the Superset. */
const part = (at: number) => screen.getAllByTestId(/^superset-(half|line)$/)[at];
/** Whether the Exercise at `at` says it is done with the round. */
const ticked = (at: number) => within(part(at)).queryByTestId("round-done") !== null;
/** What ✓ logs. */
const lit = () => done(1, "Bench").props.accessibilityLabel;

describe("the set screen of a Superset", () => {
  it("shows both Exercises with their numbers over one ✓, which has no word, and the Superset's link sign by the set", async () => {
    await setup();
    expect(screen.getAllByTestId("superset-half")).toHaveLength(2);
    expect(part(0)).toHaveTextContent(/Bench/);
    expect(part(1)).toHaveTextContent(/Row/);
    expect(field("Load (kg)", 1, "Bench")).toHaveDisplayValue("60");
    expect(field("Load (kg)", 1, "Row")).toHaveDisplayValue("50");
    expect(screen.getAllByRole("button", { name: /^Done,/ })).toHaveLength(1);
    expect(within(done(1, "Bench")).queryByText("Done")).toBeNull();
    expect(screen.getByTestId("superset-sign")).toBeTruthy();
    expect(screen.getByTestId("set-position")).toHaveAccessibleName("Set 1 of 3");
    expect(screen.queryByText(/Superset/)).toBeNull();
    expect(button("Bench, Set 1 of 3")).toBeSelected();
    expect(button("Row, Set 1 of 3")).not.toBeSelected();
    expect(textProblems()).toEqual([]);
  });

  it("logs the lit one only, ticks it and lights the other, and rests once after the round", async () => {
    const { api, id } = await setup();
    await logDone(1, "Bench");
    expect(logged(api, id)).toEqual(["Bench:1", "Row:0"]);
    expect(api.getSession(id)!.rest).toBeNull();
    expect([ticked(0), ticked(1)]).toEqual([true, false]);
    expect(button("Row, Set 1 of 3")).toBeSelected();
    // The ticked one shows the set it does next.
    expect(field("Reps", 2, "Bench")).toHaveDisplayValue("9");
    await logDone(1, "Row");
    expect(logged(api, id)).toEqual(["Bench:1", "Row:1"]);
    expect(screen.getByTestId("rest-timer")).toBeTruthy();
    expect(screen.getAllByTestId("just-logged")).toHaveLength(2);
  });

  it("changes the numbers of the other half without lighting it", async () => {
    const { api, id } = await setup();
    await press("Increase Reps set 1 Row");
    expect(field("Reps", 1, "Row")).toHaveDisplayValue("12");
    expect(lit()).toBe("Done, set 1 Bench");
    await logDone(1, "Bench");
    await logDone(1, "Row");
    expect(api.getSession(id)!.exercises[1].setLogs[0].amount).toBe(12);
  });

  it("lights the other half at a press on it, so that it can be done first", async () => {
    const { api, id } = await setup();
    await press("Row, Set 1 of 3");
    await logDone(1, "Row");
    expect(logged(api, id)).toEqual(["Bench:0", "Row:1"]);
    expect([ticked(0), ticked(1)]).toEqual([false, true]);
    await logDone(1, "Bench");
    expect(screen.getByTestId("rest-timer")).toBeTruthy();
  });

  it("lights the half a number is typed in, so that ✓ logs what is seen", async () => {
    await setup();
    await fireEvent(field("Reps", 1, "Row"), "focus");
    expect(done(1, "Row")).toBeTruthy();
  });

  it("keeps only the typed half and the ✓ while a number is typed", async () => {
    await setup();
    await fireEvent(field("Reps", 1, "Row"), "focus");
    await act(async () => DeviceEventEmitter.emit("keyboardDidShow", { endCoordinates: { height: 300 } }));
    expect(screen.getAllByTestId("superset-half")).toHaveLength(1);
    expect(field("Reps", 1, "Row")).toBeTruthy();
    expect(screen.queryByLabelText("Reps set 1 Bench")).toBeNull();
    expect(screen.queryByTestId("set-position")).toBeNull();
    expect(done(1, "Row")).toBeTruthy();
    await act(async () => DeviceEventEmitter.emit("keyboardDidHide"));
    expect(screen.getAllByTestId("superset-half")).toHaveLength(2);
  });

  it("keeps an Exercise with no set left, ticked, with what it did, and goes on with the other", async () => {
    const { api, id } = await setup([
      { name: "Bench", sets: 2, load: 60, amount: 8 },
      { name: "Row", sets: 1, load: 50, amount: 10 },
    ]);
    await logDone(1, "Bench");
    await logDone(1, "Row");
    await pass(1);
    await press("Start set");
    expect([ticked(0), ticked(1)]).toEqual([false, true]);
    expect(part(1)).toHaveTextContent(/Row50 kg × 11 reps/);
    expect(screen.queryByLabelText(/set \d Row$/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Row/ })).toBeNull();
    await logDone(2, "Bench");
    expect(logged(api, id)).toEqual(["Bench:2", "Row:1"]);
  });

  it("does both sides of a unilateral Exercise in its half before the other lights up", async () => {
    const { api, id } = await setup([{ name: "Bench", unilateral: true }, { name: "Row" }]);
    await logDone(1, "Bench");
    expect(done(2, "Bench")).toBeTruthy();
    expect(screen.getByTestId("set-position")).toHaveAccessibleName("Set 1 of 3 · Right");
    expect(ticked(0)).toBe(false);
    await logDone(2, "Bench");
    expect(done(1, "Row")).toBeTruthy();
    expect(ticked(0)).toBe(true);
    expect(logged(api, id)).toEqual(["Bench:2", "Row:0"]);
  });

  it("shrinks those of three or more not being done to a line with photo, name and numbers", async () => {
    await setup([
      { name: "Bench", load: 60, amount: 8 },
      { name: "Row", load: 50, amount: 10 },
      { name: "Curl", load: 15, amount: 12 },
    ]);
    expect(screen.getAllByTestId("superset-half")).toHaveLength(1);
    const lines = screen.getAllByTestId("superset-line");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toHaveTextContent(/Row50 kg × 11 reps$/);
    expect(lines[1]).toHaveTextContent(/Curl15 kg × 13 reps$/);
    expect(within(lines[0]).getByTestId("exercise-photo", { includeHiddenElements: true })).toBeTruthy();
    // In the Superset's order, whichever is lit.
    await press("Curl, Set 1 of 3, 15 kg × 13 reps");
    expect(done(1, "Curl")).toBeTruthy();
    expect(screen.getAllByTestId(/^superset-(half|line)$/).map((view) => view.props.testID)).toEqual([
      "superset-line",
      "superset-line",
      "superset-half",
    ]);
  });

  it.each([
    ["bodyweight", ["Added load (kg)", "Reps"]],
    ["assisted", ["Assistance (kg)", "Reps"]],
    ["time", ["Load (kg)", "Seconds"]],
    ["distance", ["Distance (km)"]],
  ] as const)("gives a %s Exercise the tiles it has by itself", async (loadType, tiles) => {
    await setup([{ name: "Bench", loadType, amount: loadType === "distance" ? 1 : 30 }, { name: "Row" }]);
    for (const label of tiles) expect(screen.getByLabelText(`${label} set 1 Bench`)).toBeTruthy();
    expect(screen.getAllByLabelText(/ set 1 Bench$/).filter((view) => "value" in view.props)).toHaveLength(tiles.length);
  });

  it("puts − and + beside the number where a half is too low for them under it", async () => {
    await setup();
    expect(screen.getAllByTestId("stepper-beside")).toHaveLength(4);
    expect(screen.queryByTestId("stepper-under")).toBeNull();
  });

  it("puts − and + under the number where there is room", async () => {
    await setup(PAIR, { tall: true });
    expect(screen.getAllByTestId("stepper-under")).toHaveLength(4);
    expect(screen.queryByTestId("stepper-beside")).toBeNull();
  });

  it("tells a screen reader what ✓ logs and what follows it", async () => {
    await setup();
    expect(done(1, "Bench").props.accessibilityHint).toBe("Then Row");
    await logDone(1, "Bench");
    expect(done(1, "Row").props.accessibilityHint).toBe("Then Bench");
  });

  it("says that the same Exercise follows its other side", async () => {
    await setup([{ name: "Bench", unilateral: true }, { name: "Row" }]);
    expect(done(1, "Bench").props.accessibilityHint).toBe("Then Bench");
  });

  it("says nothing follows the last set of all", async () => {
    await setup([
      { name: "Bench", sets: 1 },
      { name: "Row", sets: 1 },
    ]);
    await logDone(1, "Bench");
    expect(done(1, "Row").props.accessibilityHint).toBeUndefined();
  });

  it("is the same screen with Start where the next set is looked at during the rest", async () => {
    await setup();
    await logDone(1, "Bench");
    await logDone(1, "Row");
    await press(/^Next in Superset/);
    expect(screen.getAllByTestId("superset-half")).toHaveLength(2);
    expect(button("Start set")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Done,/ })).toBeNull();
  });

  it.each(["skipped", "split"])("is the regular set screen once the other is %s", async (how) => {
    const { api, id } = await setup();
    const live = liveSessionOf(api, id);
    const row = live.read().exercises[1].exercise;
    await act(async () => {
      if (how === "split") live.changeSuperset(row, null);
      else live.skip([row], { go: false });
    });
    expect(screen.queryByTestId("superset-half")).toBeNull();
    expect(screen.getByTestId("session-exercise-name")).toHaveTextContent("Bench");
  });

  it("brings back the lit one with Undo of a skip", async () => {
    await setup();
    await logDone(1, "Bench");
    await pass(1);
    await press("Skip the sets left");
    await press("Undo");
    expect(done(1, "Row")).toBeTruthy();
  });

  it("has the lit half's options, warm-ups and extra set", async () => {
    await setup([
      { name: "Bench", sets: 1 },
      { name: "Row", sets: 1 },
    ]);
    await press("Row, Set 1 of 1");
    expect(button("Add set Row")).toBeTruthy();
    expect(button("Warm-ups Row")).toBeTruthy();
    expect(button("Options set 1 Row")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Warm-ups Bench" })).toBeNull();
  });
});

describe("the set to do next of a Superset, as everything reads it", () => {
  it("is the one lit", async () => {
    const { api, id } = await setup();
    await press("Row, Set 1 of 3");
    expect(liveSessionOf(api, id).read().next?.exercise.exerciseId).toBe("Row");
  });
});
