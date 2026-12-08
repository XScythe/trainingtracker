import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { SessionScreen } from "../src/components/SessionScreen";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import { footerLayout } from "./support/layout";
import { textProblems } from "./support/rendered-text";

jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: "light" } }));
jest.mock("../src/notifications/rest-notification", () => ({
  alertRestOver: jest.fn(async () => undefined),
  canAlertOnTime: jest.fn(async () => true),
  cancelRestEnd: jest.fn(async () => undefined),
  requestExactAlarmAccess: jest.fn(async () => undefined),
  scheduleRestEnd: jest.fn(async () => undefined),
}));
jest.setTimeout(60000);

/** The shortest screen the app is built for, and what Android's navigation bar takes from its bottom, in dp. */
const SCREEN_HEIGHT = 640;
const NAVIGATION_BAR = 48;
/** How far above the safe area's bottom a control may reach and still lie within the bottom third of the screen. */
const BOTTOM_THIRD = SCREEN_HEIGHT / 3 - NAVIGATION_BAR;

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

/** Home dumbbells; Upper A with Bench Press and Fly, three sets each. */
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

/** A finished Upper A in which Bench Press did 60 kg × 8 twice. */
const trainOnce = (api: AppDataApi, workoutTemplateId: string) => {
  const session = api.startSession({ workoutTemplateId });
  for (const rir of [2, 1]) api.recordSetLog(session.exercises[0]!.id, { setType: "working", amount: 8, loadKg: 60, rir });
  api.finishSession(session.id);
};

const open = (api: AppDataApi, sessionId: string) =>
  render(
    <AppDataProvider api={api}>
      <SessionScreen sessionId={sessionId} />
    </AppDataProvider>,
  );
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const footer = () => within(screen.getByTestId("screen-footer"));
const texts = (testID: string) => screen.queryAllByTestId(testID);
const expectTexts = (testID: string, expected: string[]) => {
  expect(texts(testID)).toHaveLength(expected.length);
  for (const [i, text] of expected.entries()) expect(texts(testID)[i]).toHaveTextContent(text);
};

beforeEach(() => jest.clearAllMocks());

describe("the live Session in thumb reach", () => {
  it("pins the log-set button to the bottom: 56 dp, accent, full width, in the bottom third", async () => {
    const { api, upper } = setup();
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    const button = footerLayout("Record set Bench Press");
    expect(button.minHeight).toBeGreaterThanOrEqual(56);
    expect(button.topAboveBottom).toBeLessThanOrEqual(BOTTOM_THIRD);
    // Accent once the set can be saved.
    await type("Load (kg) Bench Press", "40");
    await type("Reps Bench Press", "8");
    expect(footer().getByRole("button", { name: "Record set Bench Press" }).props.className).toContain("bg-accent");
    // The only one: no card has its own.
    expect(screen.getAllByRole("button", { name: /^Record set/ })).toHaveLength(1);
  });

  it("puts the Rest Timer's controls there too, 56 dp, while a rest runs", async () => {
    const { api, upper } = setup();
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await type("Load (kg) Bench Press", "40");
    await type("Reps Bench Press", "8");
    await press("Record set Bench Press");

    expect(footer().getByTestId("rest-timer")).toHaveTextContent("Rest 2:30");
    expect(footer().getByTestId("rest-timer").props.className).toContain("text-display");
    for (const name of ["Subtract 15 seconds", "Add 15 seconds", "Skip rest", "Record set Bench Press"]) {
      const control = footerLayout(name);
      expect(control.minHeight).toBeGreaterThanOrEqual(56);
      expect(control.topAboveBottom).toBeLessThanOrEqual(BOTTOM_THIRD);
    }
    expect(footer().getByRole("button", { name: "Add 15 seconds" })).toHaveTextContent("+15 s");
    expect(footer().getByRole("button", { name: "Subtract 15 seconds" })).toHaveTextContent("−15 s");
  });

  it("shows load and reps as display-size numbers", async () => {
    const { api, upper } = setup();
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    for (const field of ["Load (kg) Bench Press", "Reps Bench Press"]) {
      expect(screen.getByLabelText(field).props.className).toContain("text-display");
    }
  });

  it("draws its text only as the style guide allows, mid-set with a rest running", async () => {
    const { api, upper } = setup();
    trainOnce(api, upper.id);
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await press("Record set Bench Press");
    expect(textProblems()).toEqual([]);
  });
});

describe("the Exercise the log-set button records on", () => {
  it("is the first with sets still to do, so a resumed Session carries on where it stopped", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    for (let i = 0; i < 3; i++) api.recordSetLog(session.exercises[0]!.id, { setType: "working", amount: 8, loadKg: 60, rir: null });
    await open(api, session.id);
    expect(footer().getByText("Fly · set 1")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Log next Fly" })).toBeChecked();
  });

  it("follows the Exercise last chosen or typed in, and stays there after a set", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    expect(footer().getByText("Bench Press · set 1")).toBeTruthy();

    await fireEvent.press(screen.getByRole("radio", { name: "Log next Fly" }));
    expect(footer().getByRole("button", { name: "Record set Fly" })).toBeDisabled();

    await type("Reps Bench Press", "8");
    await type("Load (kg) Bench Press", "40");
    expect(footer().getByText("Bench Press · set 1")).toBeTruthy();
    await press("Record set Bench Press");
    expect(footer().getByText("Bench Press · set 2")).toBeTruthy();

    await fireEvent.press(screen.getByRole("radio", { name: "RIR 1 Fly" }));
    expect(footer().getByRole("button", { name: "Record set Fly" })).toBeTruthy();
    await fireEvent(screen.getByLabelText("Reps Bench Press"), "focus");
    expect(footer().getByRole("button", { name: "Record set Bench Press" })).toBeTruthy();
  });

  it("moves to another when the one chosen is skipped, and is not asked about with one Exercise", async () => {
    const { api, upper } = setup();
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await fireEvent.press(screen.getByRole("radio", { name: "Log next Fly" }));
    await press("Skip Fly");
    expect(footer().getByRole("button", { name: "Record set Bench Press" })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: /^Log next/ })).toBeNull();
    await press("Skip Bench Press");
    expect(screen.queryByTestId("screen-footer")).toBeNull();
  });
});

describe("what to beat and what to aim for", () => {
  it("sits beside each set in muted text", async () => {
    const { api, upper } = setup();
    trainOnce(api, upper.id);
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    const suggested = "Suggested: 60 kg × 9 reps";
    expectTexts("previous-set", ["Previous: 60 kg × 8 reps · RIR 2"]);
    expectTexts("suggested-set", [suggested]);

    await press("Record set Bench Press");
    expectTexts("previous-set", ["Previous: 60 kg × 8 reps · RIR 2", "Previous: 60 kg × 8 reps · RIR 1"]);
    expectTexts("suggested-set", [suggested, suggested]);
    for (const text of [...texts("previous-set"), ...texts("suggested-set")]) expect(text.props.className).toContain("text-text-muted");
  });

  it("suggests nothing from sets logged under another Load Type, which still read as they were logged", async () => {
    const { api, upper } = setup();
    trainOnce(api, upper.id);
    const bench = api.getExercise("Bench_Press")!;
    api.updateExercise("Bench_Press", {
      name: bench.name,
      movementPattern: bench.movementPattern,
      primaryMuscles: bench.primaryMuscles,
      secondaryMuscles: bench.secondaryMuscles,
      equipment: bench.equipment,
      requiredEquipment: bench.requiredEquipment,
      loadType: "bodyweight",
      unilateral: bench.unilateral,
      notes: bench.notes,
    });
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    expectTexts("previous-set", ["Previous: 60 kg × 8 reps · RIR 2"]);
    expect(screen.queryByTestId("suggested-set")).toBeNull();
    expect(screen.getByLabelText("Reps Bench Press")).toHaveDisplayValue("");
  });
});

describe("haptic feedback", () => {
  it("is one light impact for each set logged, and none for the Rest Timer or a set that cannot be saved", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    await press("Record set Bench Press");
    expect(Haptics.impactAsync).not.toHaveBeenCalled();

    await type("Load (kg) Bench Press", "40");
    await type("Reps Bench Press", "8");
    await press("Record set Bench Press");
    expect(jest.mocked(Haptics.impactAsync).mock.calls).toEqual([["light"]]);
    await act(async () => undefined);
    await press("Add 15 seconds");
    await press("Skip rest");
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    expect(api.getSession(session.id)!.exercises[0]!.setLogs).toHaveLength(1);
  });
});
