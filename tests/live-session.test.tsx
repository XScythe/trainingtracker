import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { SessionScreen } from "../src/components/SessionScreen";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import { canAlertOnTime } from "../src/notifications/rest-notification";
import { footerLayout } from "./support/layout";
import { textProblems } from "./support/rendered-text";
import { kg } from "../src/domain/units";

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

/** Compact and common portrait screens in dp, Android's bottom insets (gesture bar and three buttons) and system text sizes. */
const HEIGHTS = [568, 600, 640, 915];
const WIDTHS = [320, 360, 412];
const BOTTOM_INSETS = [0, 24, 48];
const FONT_SCALES = [1, 1.3, 1.6, 2];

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
  for (const rir of [2, 1])
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir });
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

/** Records every prescribed set of both Exercises, so that no set is expected. */
const finishSets = (api: AppDataApi, sessionId: string) => {
  for (const { id } of api.getSession(sessionId)!.exercises) {
    for (let i = 0; i < 3; i++) api.recordSetLog(id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(40), rir: null });
  }
};

const RUNNING = ["Subtract 15 seconds", "Add 15 seconds", "Skip rest"];
const LOG = "Record set Bench Press";
/** Every state the footer has: the rest (none, running or over), with or without an Exercise a set is expected on. */
const FOOTER_STATES = [
  { state: "idle", restEndsIn: null, expected: true, controls: [LOG] },
  { state: "a rest running", restEndsIn: 90, expected: true, controls: [...RUNNING, LOG] },
  { state: "a rest running, every set done", restEndsIn: 90, expected: false, controls: RUNNING },
  { state: "a rest running whose alert may be late", restEndsIn: 90, expected: true, controls: [...RUNNING, LOG], late: true },
  { state: "the rest over", restEndsIn: -5, expected: true, controls: ["Skip rest", LOG] },
  { state: "the rest over, every set done", restEndsIn: -5, expected: false, controls: ["Skip rest"] },
];

describe("the live Session in thumb reach", () => {
  it("pins the log-set button to the bottom: accent, full width, the only one", async () => {
    const { api, upper } = setup();
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    // Accent once the set can be saved.
    await type("Load (kg) Bench Press", "40");
    await type("Reps Bench Press", "8");
    expect(footer().getByRole("button", { name: LOG }).props.className).toContain("bg-accent");
    expect(footerLayout(LOG, { width: 360, fontScale: 1 }).width).toBe(360 - 32);
    // The only one: no card has its own.
    expect(screen.getAllByRole("button", { name: /^Record set/ })).toHaveLength(1);
  });

  it.each(FOOTER_STATES)(
    "keeps each control 56 dp and in the bottom third on every screen and text size, with $state",
    async ({ restEndsIn, expected, controls, late }) => {
      jest.mocked(canAlertOnTime).mockResolvedValue(!late);
      const { api, upper } = setup();
      const session = api.startSession({ workoutTemplateId: upper.id });
      if (!expected) finishSets(api, session.id);
      if (restEndsIn !== null) api.setRestEndsAt(session.id, Date.now() + restEndsIn * 1000);
      await open(api, session.id);
      await act(async () => undefined);
      expect(footer().queryByRole("button", { name: "Allow exact alarms" }) !== null).toBe(Boolean(late));
      // These are all the footer's controls, but the exact-alarm setting above the countdown.
      const pressable = footer()
        .getAllByRole("button")
        .map((b) => b.props.accessibilityLabel)
        .filter((name) => name !== "Allow exact alarms");
      expect(pressable).toEqual(controls);

      const outside: string[] = [];
      for (const name of controls) {
        for (const width of WIDTHS) {
          for (const fontScale of FONT_SCALES) {
            const { minHeight, height, width: across, topAboveBottom } = footerLayout(name, { width, fontScale });
            expect(minHeight).toBeGreaterThanOrEqual(56);
            expect(height).toBe(56);
            expect(across).toBeGreaterThanOrEqual(56);
            for (const screenHeight of HEIGHTS) {
              for (const inset of BOTTOM_INSETS) {
                if (topAboveBottom + inset > screenHeight / 3)
                  outside.push(`${name} at ${width}×${screenHeight}, inset ${inset}, text ×${fontScale}`);
              }
            }
          }
        }
      }
      expect(outside).toEqual([]);
    },
  );

  it("shows the countdown large, with its controls named", async () => {
    const { api, upper } = setup();
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await type("Load (kg) Bench Press", "40");
    await type("Reps Bench Press", "8");
    await press(LOG);

    expect(footer().getByTestId("rest-timer")).toHaveTextContent("Rest 2:30");
    expect(footer().getByTestId("rest-timer").props.className).toContain("text-display");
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

/** A finished Upper A in which both Exercises did 40 kg × 8, so each has a Progression Suggestion. */
const trainBoth = (api: AppDataApi, workoutTemplateId: string) => {
  const session = api.startSession({ workoutTemplateId });
  for (const { id } of session.exercises)
    api.recordSetLog(id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(40), rir: null });
  api.finishSession(session.id);
};
const superset = (api: AppDataApi, workoutTemplateId: string) =>
  api.groupSuperset(
    workoutTemplateId,
    api.listExerciseSlots(workoutTemplateId).map((s) => s.id),
  );
/** Taps the one log-set button, whatever it records on, `times` times, and says what each tap recorded on. */
const tapLogSet = async (times: number) => {
  const names: string[] = [];
  for (let i = 0; i < times; i++) {
    const button = footer().getByRole("button", { name: /^Record set/ });
    names.push(String(button.props.accessibilityLabel).replace("Record set ", ""));
    // Set Logs are ordered by the millisecond they were recorded in.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 2)));
    await fireEvent.press(button);
  }
  return names;
};
/** The footer's caption: the Exercise the next set is logged on, and which set of it; null when none is expected. */
const caption = () => screen.queryByTestId("log-set-target");
const loggedOn = (api: AppDataApi, sessionId: string) => api.getSession(sessionId)!.exercises.map((e) => e.setLogs.length);

describe("the Exercise the log-set button records on", () => {
  it("is the next of the prescribed sets, one tap each, to the end", async () => {
    const { api, upper } = setup();
    trainBoth(api, upper.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    expect(await tapLogSet(6)).toEqual(["Bench Press", "Bench Press", "Bench Press", "Fly", "Fly", "Fly"]);
    expect(loggedOn(api, session.id)).toEqual([3, 3]);
    expect(caption()).toBeNull();
  });

  it("goes round a Superset, one tap each", async () => {
    const { api, upper } = setup();
    superset(api, upper.id);
    trainBoth(api, upper.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    expect(await tapLogSet(6)).toEqual(["Bench Press", "Fly", "Bench Press", "Fly", "Bench Press", "Fly"]);
    expect(caption()).toBeNull();
  });

  it.each([
    { logged: [0], expected: "Fly · set 1" },
    { logged: [0, 1, 0], expected: "Fly · set 2" },
    { logged: [0, 1], expected: "Bench Press · set 2" },
    { logged: [1], expected: "Bench Press · set 1" },
  ])("resumes a Superset after sets on members $logged on $expected", async ({ logged, expected }) => {
    const { api, upper } = setup();
    superset(api, upper.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    for (const member of logged) {
      // Set Logs are ordered by the millisecond they were recorded in.
      await new Promise<void>((resolve) => setTimeout(resolve, 2));
      api.recordSetLog(session.exercises[member].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(40), rir: null });
    }
    await open(api, session.id);
    expect(caption()).toHaveTextContent(expected);
  });

  it("is the first with sets still to do, so a resumed Session carries on where it stopped", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    for (let i = 0; i < 3; i++)
      api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
    await open(api, session.id);
    expect(caption()).toHaveTextContent("Fly · set 1");
    expect(screen.getByRole("radio", { name: "Log next Fly" })).toBeChecked();
  });

  it("takes another Exercise when it is chosen or its entry is changed, and stays while it has sets to do", async () => {
    const { api, upper } = setup();
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    expect(caption()).toHaveTextContent("Bench Press · set 1");

    await fireEvent.press(screen.getByRole("radio", { name: "Log next Fly" }));
    expect(footer().getByRole("button", { name: "Record set Fly" })).toBeDisabled();
    await type("Reps Bench Press", "8");
    expect(caption()).toHaveTextContent("Bench Press · set 1");
    await fireEvent.press(screen.getByRole("radio", { name: "RIR 1 Fly" }));
    expect(caption()).toHaveTextContent("Fly · set 1");
    await type("Load (kg) Fly", "10");
    await type("Reps Fly", "8");
    await press("Record set Fly");
    expect(caption()).toHaveTextContent("Fly · set 2");
  });

  it("takes an extra set only when asked, then expects none again", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    finishSets(api, session.id);
    await open(api, session.id);
    expect(caption()).toBeNull();
    expect(screen.queryByTestId("screen-footer")).toBeNull();

    await fireEvent.press(screen.getByRole("radio", { name: "Log next Bench Press" }));
    await type("Load (kg) Bench Press", "40");
    await type("Reps Bench Press", "8");
    await press(LOG);
    expect(loggedOn(api, session.id)).toEqual([4, 3]);
    expect(caption()).toBeNull();
  });

  it("goes back to the prescribed sequence after an extra set on a finished Exercise", async () => {
    const { api, upper } = setup();
    trainBoth(api, upper.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    await tapLogSet(4);
    await fireEvent.press(screen.getByRole("radio", { name: "Log next Bench Press" }));
    expect(await tapLogSet(2)).toEqual(["Bench Press", "Fly"]);
    expect(loggedOn(api, session.id)).toEqual([4, 2]);
  });

  it("offers the choice for an extra set when the only Exercise is finished", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.skipSessionExercise(session.exercises[1].id);
    for (let i = 0; i < 3; i++)
      api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(40), rir: null });
    await open(api, session.id);
    expect(caption()).toBeNull();
    await fireEvent.press(screen.getByRole("radio", { name: "Log next Bench Press" }));
    expect(caption()).toHaveTextContent("Bench Press · set 4");
  });

  it.each([
    { how: "opening its Warm-up helper", act: () => press("Warm-up Fly") },
    {
      how: "opening and closing its Warm-up helper",
      act: async () => {
        await press("Warm-up Fly");
        await press("Warm-up Fly");
      },
    },
    { how: "focusing its load", act: () => fireEvent(screen.getByLabelText("Load (kg) Fly"), "focus") },
    { how: "focusing its reps", act: () => fireEvent(screen.getByLabelText("Reps Fly"), "focus") },
    { how: "pressing the Set Type already chosen", act: () => fireEvent.press(screen.getByRole("radio", { name: "Working Fly" })) },
    { how: "pressing the RIR already chosen", act: () => fireEvent.press(screen.getByRole("radio", { name: "No RIR Fly" })) },
    {
      how: "opening and closing its demo",
      act: async () => {
        await press("Demo Fly");
        await press("Close demo Fly");
      },
    },
    { how: "moving it", act: () => press("Move up Fly") },
  ])("is not changed by $how on another Exercise", async ({ act: browse }) => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    // One set of Bench Press, so that moving Fly above it does not change what is expected.
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(40), rir: null });
    await open(api, session.id);
    await browse();
    expect(caption()).toHaveTextContent("Bench Press · set 2");
  });

  it("is not changed by browsing another Exercise's plates", async () => {
    const barbell = (name: string): BundledExercise => ({ ...exercise(name), equipment: "barbell", equipmentCategories: ["barbell"] });
    const api = createAppDataApi(openTestDatabase(), [barbell("Back Squat"), barbell("Deadlift")]);
    api.setWeightUnit("kg");
    api.createGymProfile(presetSettings("commercial"));
    const session = api.startSession();
    api.addSessionExercise(session.id, "Back_Squat");
    api.addSessionExercise(session.id, "Deadlift");
    await open(api, session.id);
    await press("Plates Deadlift");
    expect(caption()).toHaveTextContent("Back Squat · set 1");
  });

  it("moves to another when the one chosen is skipped, and is not asked about with one Exercise", async () => {
    const { api, upper } = setup();
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await fireEvent.press(screen.getByRole("radio", { name: "Log next Fly" }));
    await press("Skip Fly");
    expect(footer().getByRole("button", { name: LOG })).toBeTruthy();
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
    expect(api.getSession(session.id)!.exercises[0].setLogs).toHaveLength(1);
  });
});

describe("haptic feedback on inserting warm-ups", () => {
  it.each([
    { exerciseKind: "bilateral", unilateral: false, perStep: 1 },
    { exerciseKind: "unilateral", unilateral: true, perStep: 2 },
  ])("is one light impact for the whole insertion on a $exerciseKind Exercise, none for browsing", async ({ unilateral, perStep }) => {
    const squat: BundledExercise = { ...exercise("Back Squat"), equipment: "barbell", equipmentCategories: ["barbell"], unilateral };
    const api = createAppDataApi(openTestDatabase(), [squat]);
    api.setWeightUnit("kg");
    api.createGymProfile(presetSettings("commercial"));
    const session = api.startSession();
    api.addSessionExercise(session.id, "Back_Squat");
    await open(api, session.id);
    await press("Warm-up Back Squat");
    await type("Load (kg) Back Squat", "100");
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
    const steps = screen.getAllByTestId("warm-up-suggestion").length;
    await press("Insert warm-ups Back Squat");
    expect(api.getSession(session.id)!.exercises[0].setLogs).toHaveLength(steps * perStep);
    expect(jest.mocked(Haptics.impactAsync).mock.calls).toEqual([["light"]]);
  });
});
