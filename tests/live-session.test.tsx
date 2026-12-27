import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { SessionScreen } from "../src/components/SessionScreen";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import * as notification from "../src/notifications/session-notification";
import { focusedField, installPhone, keyboardHides, keyboardIsUp, settle, tapField, typeOnKeyboard } from "./support/focus";
import { footerLayout } from "./support/layout";
import { textProblems } from "./support/rendered-text";
import { kg } from "../src/domain/units";
import { accented, chooseExercise, expectNames, reorder } from "./support/set-table";
import { showAllSets } from "./support/whole-plan";

jest.mock("react-native/Libraries/Components/TextInput/TextInput", () => require("./support/focus").focusableTextInput());
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: "light" } }));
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

const open = async (api: AppDataApi, sessionId: string) => {
  await render(
    <AppDataProvider api={api}>
      <SessionScreen sessionId={sessionId} />
    </AppDataProvider>,
  );
  await showAllSets();
};
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const footer = () => within(screen.getByTestId("screen-footer"));
beforeEach(() => jest.clearAllMocks());

/** Records every prescribed set of both Exercises, so that no set is expected. */
const finishSets = (api: AppDataApi, sessionId: string) => {
  for (const { id } of api.getSession(sessionId)!.exercises) {
    for (let i = 0; i < 3; i++) api.recordSetLog(id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(40), rir: null });
  }
};

const RUNNING = ["Pause rest", "Skip rest"];
/** The countdown on the real clock, which a busy machine lets run on for some seconds before it is read. */
const ABOUT_3M_15S = /^3m (?:1[0-5]|\d)s$/;
const ABOUT_2M_30S = /^2m (?:30|[12]\d)s$/;
const FINISH = "Finish Session";
const LOG = "Log set 1 Bench Press";
const ENTER = "Enter set 1 of Bench Press";
/** Every state the footer has: the rest (none, running or over), with or without a set expected. With none there is nothing to rest for. */
const FOOTER_STATES = [
  { state: "idle", restEndsIn: null, expected: true, controls: [ENTER] },
  { state: "a rest running", restEndsIn: 90, expected: true, controls: [...RUNNING, ENTER] },
  { state: "a rest running, every set done", restEndsIn: 90, expected: false, controls: [FINISH] },
  { state: "a rest running whose alert may be late", restEndsIn: 90, expected: true, controls: [...RUNNING, ENTER], late: true },
  { state: "the rest over", restEndsIn: -5, expected: true, controls: ["Close the Rest Timer", ENTER] },
  { state: "the rest over, every set done", restEndsIn: -5, expected: false, controls: [FINISH] },
];

/** A tap on the footer's last button, `timestamp` ms after the phone started. */
const tapAt = (timestamp: number) => fireEvent.press(footer().getAllByRole("button").at(-1)!, { nativeEvent: { timestamp } });

describe("the live Session in thumb reach", () => {
  it("pins the button that logs the next set to the bottom, full width, which does what the ✓ of its row does", async () => {
    const { api, upper } = setup();
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    // Accent once the set can be saved.
    await type("Load (kg) set 1 Bench Press", "40");
    await type("Reps set 1 Bench Press", "8");
    expect(accented()).toEqual([LOG]);
    expect(footerLayout("Log 40 kg × 8 reps", { width: 360, fontScale: 1 }).width).toBe(360 - 32);
    await press("Log 40 kg × 8 reps");
    expect(expected()).toBe("set 2 Bench Press");
    expect(footer().getByTestId("rest-timer")).toBeTruthy();
  });

  it("takes a double tap as one, on the next set and on Finish Session that takes its place", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    await type("Load (kg) set 1 Bench Press", "40");
    await type("Reps set 1 Bench Press", "8");
    const logged = () => api.getSession(session.id)!.exercises.flatMap((e) => e.setLogs).length;
    await tapAt(1000);
    await tapAt(1180);
    expect(logged()).toBe(1);
    await tapAt(2000);
    expect(logged()).toBe(2);
    await screen.unmount();

    const [, fly] = api.getSession(session.id)!.exercises;
    api.skipSessionExercise(fly.id);
    await open(api, session.id);
    await tapAt(3000);
    await tapAt(3200);
    expect(logged()).toBe(3);
    expect(api.getUnfinishedSession()).not.toBeNull();
    await tapAt(4000);
    expect(api.getUnfinishedSession()).toBeNull();
  });

  it("logs the load a set being corrected now reads, as its row does", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    await type("Load (kg) set 1 Bench Press", "40");
    await type("Reps set 1 Bench Press", "8");
    await tapAt(1000);
    await type("Load (kg) set 1 Bench Press", "45");
    expect(screen.getByLabelText("Load (kg) set 2 Bench Press")).toHaveDisplayValue("45");
    expect(footer().getByRole("button", { name: "Log 45 kg × 8 reps" })).toBeTruthy();
    await tapAt(5000);
    expect(api.getSession(session.id)!.exercises[0].setLogs.map((log) => log.loadKg)).toEqual([45, 45]);
  });

  it("asks before finishing with sets left, and says how many; with none left the button finishes", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
    await open(api, session.id);
    expect(footer().queryByRole("button", { name: FINISH })).toBeNull();
    await press(FINISH);
    expect(screen.getByText("Finish with 5 sets left?")).toBeTruthy();
    await press("Continue Session");
    expect(screen.queryByText("Finish with 5 sets left?")).toBeNull();
    expect(api.getUnfinishedSession()).not.toBeNull();
    await press(FINISH);
    await press("Finish now");
    expect(api.getUnfinishedSession()).toBeNull();
    await screen.unmount();

    const second = api.startSession({ workoutTemplateId: upper.id });
    finishSets(api, second.id);
    await open(api, second.id);
    await fireEvent.press(footer().getByRole("button", { name: FINISH }));
    expect(api.getUnfinishedSession()).toBeNull();
  });

  it("asks of an Exercise without a Set Prescription, which could always have one more set", async () => {
    const { api } = setup();
    const session = api.startSession();
    api.addSessionExercise(session.id, "Fly");
    const [{ id }] = api.getSession(session.id)!.exercises;
    api.recordSetLog(id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(20), rir: null });
    await open(api, session.id);
    expect(screen.getByTestId("session-sets")).toHaveAccessibleName("1 of 3 sets");
    await press(FINISH);
    expect(screen.getByText("Finish with 2 sets left?")).toBeTruthy();
    await press("Finish now");
    expect(api.getUnfinishedSession()).toBeNull();
  });

  it("goes on to the next freestyle Exercise after as many sets as last time, and then to Finish Session", async () => {
    const { api } = setup();
    const start = () => {
      const session = api.startSession();
      for (const id of ["Fly", "Bench_Press"]) api.addSessionExercise(session.id, id);
      return api.getSession(session.id)!;
    };
    const before = start();
    const set = { setType: "working", measure: "reps", amount: 8, loadKg: kg(20), rir: null } as const;
    for (const { id } of before.exercises) api.recordSetLog(id, set);
    api.finishSession(before.id);
    const session = start();
    await open(api, session.id);
    const logged = () => api.getSession(session.id)!.exercises.map((e) => e.setLogs.length);
    for (const expected of [
      [1, 0],
      [1, 1],
    ]) {
      await fireEvent.press(screen.getByTestId("log-next-set"));
      expect(logged()).toEqual(expected);
      // Longer than a double tap.
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));
    }
    expect(screen.queryByTestId("log-next-set")).toBeNull();
    expect(footer().getByRole("button", { name: FINISH })).toBeTruthy();
  });

  it.each(FOOTER_STATES)(
    "keeps each control 48 dp or more and in the bottom third on every screen and text size, with $state",
    async ({ restEndsIn, expected, controls, late }) => {
      jest.spyOn(notification, "canAlertOnTime").mockReturnValue(!late);
      const { api, upper } = setup();
      const session = api.startSession({ workoutTemplateId: upper.id });
      if (!expected) finishSets(api, session.id);
      if (restEndsIn !== null) api.setRest(session.id, { startedAt: Date.now(), endsAt: Date.now() + restEndsIn * 1000, reason: null });
      await open(api, session.id);
      await act(async () => undefined);
      expect(footer().queryByRole("button", { name: "Allow exact alarms" }) !== null).toBe(Boolean(late));
      // These are all the footer's controls, but the exact-alarm setting above the Rest Timer.
      const pressable = footer()
        .getAllByRole("button")
        .map((b) => b.props.accessibilityLabel)
        .filter((name) => name !== "Allow exact alarms");
      expect(pressable).toEqual(controls);
      expect(accented().includes(FINISH)).toBe(!expected);

      const outside: string[] = [];
      for (const name of controls) {
        for (const width of WIDTHS) {
          for (const fontScale of FONT_SCALES) {
            const { minHeight, height, width: across, topAboveBottom } = footerLayout(name, { width, fontScale });
            expect(minHeight).toBeGreaterThanOrEqual(48);
            expect(height).toBe(minHeight);
            expect(across).toBeGreaterThanOrEqual(52);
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
    await type("Load (kg) set 1 Bench Press", "40");
    await type("Reps set 1 Bench Press", "8");
    await press(LOG);

    expect(footer().getByTestId("rest-timer")).toHaveTextContent("2m 30s", { exact: true });
    expect(footer().getByTestId("rest-timer")).toHaveAccessibleName("Rest 2 minutes 30 seconds");
    expect(footer().getByTestId("rest-countdown").props.className).toContain("text-timer");
    for (const name of RUNNING) expect(footer().getByRole("button", { name })).toBeTruthy();
  });

  it("shows load and reps as row numbers", async () => {
    const { api, upper } = setup();
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    for (const field of ["Load (kg) set 1 Bench Press", "Reps set 1 Bench Press"]) {
      expect(screen.getByLabelText(field).props.className).toContain("text-row");
    }
  });

  it("draws its text only as the style guide allows, mid-set with a rest running", async () => {
    const { api, upper } = setup();
    trainOnce(api, upper.id);
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await press(LOG);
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
/** The ✓ of the set expected next; null when none is. */
const nextButton = () => {
  const row = screen.queryByTestId("current-set");
  return row && within(row).getByRole("button", { name: /^Log set/ });
};
/** The set expected next, e.g. "set 2 Fly"; null when none is. */
const expected = () => {
  const button = nextButton();
  return button && String(button.props.accessibilityLabel).replace("Log ", "");
};
/** Taps the ✓ of the set expected next, `times` times, and says which set each tap logged. */
const tapExpected = async (times: number) => {
  const sets: (string | null)[] = [];
  for (let i = 0; i < times; i++) {
    sets.push(expected());
    // Set Logs are ordered by the millisecond they were recorded in.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 2)));
    await fireEvent.press(nextButton()!);
  }
  return sets;
};
const loggedOn = (api: AppDataApi, sessionId: string) => api.getSession(sessionId)!.exercises.map((e) => e.setLogs.length);

describe("the set expected next", () => {
  it("is the next of the prescribed sets, one tap each, to the end", async () => {
    const { api, upper } = setup();
    trainBoth(api, upper.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    expect(await tapExpected(6)).toEqual([
      "set 1 Bench Press",
      "set 2 Bench Press",
      "set 3 Bench Press",
      "set 1 Fly",
      "set 2 Fly",
      "set 3 Fly",
    ]);
    expect(loggedOn(api, session.id)).toEqual([3, 3]);
    expect(expected()).toBeNull();
    expect(accented()).toEqual([FINISH]);
  });

  it("goes round a Superset, one tap each", async () => {
    const { api, upper } = setup();
    superset(api, upper.id);
    trainBoth(api, upper.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    expect(await tapExpected(6)).toEqual([
      "set 1 Bench Press",
      "set 1 Fly",
      "set 2 Bench Press",
      "set 2 Fly",
      "set 3 Bench Press",
      "set 3 Fly",
    ]);
    expect(expected()).toBeNull();
  });

  it.each([
    { logged: [0], next: "set 1 Fly" },
    { logged: [0, 1, 0], next: "set 2 Fly" },
    { logged: [0, 1], next: "set 2 Bench Press" },
    { logged: [1], next: "set 1 Bench Press" },
  ])("resumes a Superset after sets on members $logged on $next", async ({ logged, next }) => {
    const { api, upper } = setup();
    superset(api, upper.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    for (const member of logged) {
      // Set Logs are ordered by the millisecond they were recorded in.
      await new Promise<void>((resolve) => setTimeout(resolve, 2));
      api.recordSetLog(session.exercises[member].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(40), rir: null });
    }
    await open(api, session.id);
    expect(expected()).toBe(next);
  });

  it("is the first with sets still to do, so a resumed Session carries on where it stopped", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    for (let i = 0; i < 3; i++)
      api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
    await open(api, session.id);
    expect(expected()).toBe("set 1 Fly");
  });

  it("follows whichever row's ✓ was tapped, and stays there while it has sets to do", async () => {
    const { api, upper } = setup();
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    expect(expected()).toBe("set 1 Bench Press");
    await type("Load (kg) set 1 Fly", "10");
    await type("Reps set 1 Fly", "8");
    expect(expected()).toBe("set 1 Bench Press");
    await press("Log set 1 Fly");
    expect(expected()).toBe("set 2 Fly");
  });

  it("is a set added by hand once every prescribed set is logged", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    finishSets(api, session.id);
    await open(api, session.id);
    expect(expected()).toBeNull();
    expect(accented()).toEqual([FINISH]);

    await press("Add set Bench Press");
    expect(expected()).toBe("set 4 Bench Press");
    await press("Log set 4 Bench Press");
    expect(loggedOn(api, session.id)).toEqual([4, 3]);
    expect(expected()).toBeNull();
    // The added set is used up: no fifth is offered.
    expect(screen.queryByRole("button", { name: "Log set 5 Bench Press" })).toBeNull();
  });

  it("goes back to the prescribed sequence after an extra set on a finished Exercise", async () => {
    const { api, upper } = setup();
    trainBoth(api, upper.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    await tapExpected(4);
    await press("Add set Bench Press");
    expect(expected()).toBe("set 2 Fly");
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 2)));
    await press("Log set 4 Bench Press");
    expect(expected()).toBe("set 2 Fly");
    expect(loggedOn(api, session.id)).toEqual([4, 1]);
  });

  it.each([
    { how: "opening its Warm-up helper", act: () => chooseExercise("Warm-up", "Fly") },
    { how: "focusing its load", act: () => fireEvent(screen.getByLabelText("Load (kg) set 1 Fly"), "focus") },
    { how: "focusing its reps", act: () => fireEvent(screen.getByLabelText("Reps set 1 Fly"), "focus") },
    {
      how: "choosing in a set's sheet",
      act: async () => {
        await press("Options set 1 Fly");
        await fireEvent.press(screen.getByRole("radio", { name: "RIR 1 set 1 Fly" }));
        await press("Done set 1 Fly");
      },
    },
    {
      how: "opening and closing its demo",
      act: async () => {
        await chooseExercise("How to", "Fly");
        await press("Close demo Fly");
      },
    },
    { how: "moving it", act: () => reorder("Move up", "Fly") },
  ])("is not changed by $how on another Exercise", async ({ act: browse }) => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    // One set of Bench Press, so that moving Fly above it does not change what is expected.
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(40), rir: null });
    await open(api, session.id);
    await browse();
    expect(expected()).toBe("set 2 Bench Press");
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
    await chooseExercise("Plates", "Deadlift");
    expect(expected()).toBe("set 1 Back Squat");
  });

  it("moves on when the Exercise expected is skipped, leaving Finish Session in the footer", async () => {
    const { api, upper } = setup();
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    await chooseExercise("Skip", "Bench Press");
    expect(expected()).toBe("set 1 Fly");
    await chooseExercise("Skip", "Fly");
    expect(expected()).toBeNull();
    expect(footer().getByRole("button", { name: FINISH })).toBeTruthy();
  });
});

describe("what to beat and what to aim for", () => {
  it("has last Session's set beside each row in muted text, and the suggestion filled into the row", async () => {
    const { api, upper } = setup();
    trainOnce(api, upper.id);
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    const beside = ["Previous set 1 Bench Press: 60 kg × 8 reps · 2 reps left", "Previous set 2 Bench Press: 60 kg × 8 reps · 1 rep left"];
    expectNames("previous-set", beside);
    expect(screen.getByLabelText("Load (kg) set 1 Bench Press")).toHaveDisplayValue("60");
    expect(screen.getByLabelText("Reps set 1 Bench Press")).toHaveDisplayValue("9");

    await press(LOG);
    // The set just logged says how it compares; the one still to do keeps what to beat.
    expectNames("previous-set", [`${beside[0]}, now +1 rep`, beside[1]]);
    expect(screen.getByLabelText("Reps set 2 Bench Press")).toHaveDisplayValue("9");
    for (const cell of screen.getAllByTestId("previous-set")) {
      expect(within(cell).getByText("60 × 8").props.className).toContain("text-text-muted");
    }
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
    expectNames("previous-set", [
      "Previous set 1 Bench Press: 60 kg × 8 reps · 2 reps left",
      "Previous set 2 Bench Press: 60 kg × 8 reps · 1 rep left",
    ]);
    expect(screen.getByLabelText("Added load (kg) set 1 Bench Press")).toHaveDisplayValue("");
    expect(screen.getByLabelText("Reps set 1 Bench Press")).toHaveDisplayValue("");
  });
});

describe("haptic feedback", () => {
  it("is one light impact for each set logged, and none for the Rest Timer or a set that cannot be saved", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    await press(LOG);
    expect(Haptics.impactAsync).not.toHaveBeenCalled();

    await type("Load (kg) set 1 Bench Press", "40");
    await type("Reps set 1 Bench Press", "8");
    await press(LOG);
    expect(jest.mocked(Haptics.impactAsync).mock.calls).toEqual([["light"]]);
    await act(async () => undefined);
    await press("Pause rest");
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
    await chooseExercise("Warm-up", "Back Squat");
    await type("Load (kg) set 1 Back Squat", "100");
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
    const steps = screen.getAllByTestId("warm-up-suggestion").length;
    const rows = () => screen.getAllByRole("button", { name: /^Log set \d+ Back Squat$/ }).length;
    const before = rows();
    await press("Add warm-ups Back Squat");
    expect(rows()).toBe(before + steps * perStep);
    expect(jest.mocked(Haptics.impactAsync).mock.calls).toEqual([["light"]]);
  });
});

describe("the keyboard and an options sheet", () => {
  beforeEach(() => installPhone());
  afterEach(() => jest.restoreAllMocks());

  // Android gives a focused field the keyboard again when the sheet's window closes (journey 5's flow met it covering Add Exercise).
  // Opening the sheet lets go of the field's focus, so nothing is left to bring it back.
  it.each([
    { sheet: "an Exercise's", open: () => press("Options Bench Press"), close: "Close" },
    { sheet: "an open set's", open: () => press("Options set 3 Bench Press"), close: "Done set 3 Bench Press" },
    {
      sheet: "a logged set's",
      open: () => fireEvent(screen.getByRole("button", { name: /^Logged set 1 Bench Press/ }), "longPress"),
      close: "Done set 1 Bench Press",
    },
    { sheet: "a logged set's, from its set column", open: () => press("Options set 1 Bench Press"), close: "Done set 1 Bench Press" },
    { sheet: "another Exercise's", open: () => press("Options Fly"), close: "Close" },
  ])("is away once $sheet sheet has opened and closed", async ({ open: openSheet, close }) => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(40), rir: null });
    await open(api, session.id);
    await tapField("Load (kg) set 2 Bench Press");
    await openSheet();
    await press(close);
    await settle();
    expect(keyboardIsUp()).toBe(false);
    expect(focusedField()).toBeNull();
  });

  it("stays up through typing and ✓, and types into the next set", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    await tapField("Load (kg) set 1 Bench Press");
    await typeOnKeyboard("60");
    await tapField("Reps set 1 Bench Press");
    await typeOnKeyboard("8");
    await press("Log set 1 Bench Press");
    expect(keyboardIsUp()).toBe(true);
    await typeOnKeyboard("62");
    expect(screen.getByLabelText("Load (kg) set 2 Bench Press")).toHaveDisplayValue("62");
  });

  it("keeps a digit typed before the suggested number was selected", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    await tapField("Load (kg) set 1 Bench Press");
    await typeOnKeyboard("60");
    await tapField("Reps set 1 Bench Press");
    await typeOnKeyboard("8");
    await press("Log set 1 Bench Press");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 2 Bench Press"), "6");
    await typeOnKeyboard("2");
    expect(screen.getByLabelText("Load (kg) set 2 Bench Press")).toHaveDisplayValue("62");
  });

  // Android was seen to keep the keyboard down when the logged row's field sent it away as the next one asked for it.
  it.each([
    { how: "the row's ✓", log: () => press("Log set 1 Bench Press") },
    { how: "the button at the bottom", log: () => fireEvent.press(screen.getByTestId("log-next-set")) },
  ])("is never sent away between two sets by $how", async ({ log }) => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await open(api, session.id);
    await tapField("Load (kg) set 1 Bench Press");
    await typeOnKeyboard("60");
    await tapField("Reps set 1 Bench Press");
    await typeOnKeyboard("8");
    await log();
    await settle();
    expect(focusedField()).toBe("Load (kg) set 2 Bench Press");
    expect(keyboardHides()).toBe(0);
    // The load just logged is suggested there: typing replaces it.
    expect(screen.getByLabelText("Load (kg) set 2 Bench Press")).toHaveDisplayValue("60");
    await typeOnKeyboard("62.5");
    expect(screen.getByLabelText("Load (kg) set 2 Bench Press")).toHaveDisplayValue("62.5");
  });
});

describe("live feedback on the set just logged", () => {
  const startAfter = async (sets: { amount: number; loadKg: number; rir?: number }[]) => {
    const { api, upper } = setup();
    const before = api.startSession({ workoutTemplateId: upper.id });
    for (const { amount, loadKg, rir } of sets) {
      api.recordSetLog(before.exercises[0].id, { setType: "working", measure: "reps", amount, loadKg: kg(loadKg), rir: rir ?? null });
    }
    api.finishSession(before.id);
    await open(api, api.startSession({ workoutTemplateId: upper.id }).id);
    return api;
  };
  const log = async (set: number, load: string, reps: string) => {
    await type(`Load (kg) set ${set} Bench Press`, load);
    await type(`Reps set ${set} Bench Press`, reps);
    await press(`Log set ${set} Bench Press`);
  };
  const expectCaptions = (texts: (string | RegExp)[]) => {
    const lines = footer().queryAllByTestId("rest-caption");
    expect(lines).toHaveLength(texts.length);
    for (const [i, text] of texts.entries()) expect(lines[i]).toHaveTextContent(text);
  };

  it.each([
    { how: "more load", load: "62.5", reps: "8", detail: "+2.5 kg", progress: true },
    { how: "one more rep", load: "60", reps: "9", detail: "+1 rep", progress: true },
    { how: "fewer reps", load: "60", reps: "6", detail: "−2 reps", progress: false },
    { how: "the same", load: "60", reps: "8", detail: "same", progress: false },
  ])("says under last time's set how it compares: $how", async ({ load, reps, detail, progress }) => {
    await startAfter([{ amount: 8, loadKg: 60 }]);
    await log(1, load, reps);
    const shown = within(screen.getAllByTestId("previous-set")[0]).getByText(detail);
    expect(shown.props.className).toContain(progress ? "text-accent" : "text-text-muted");
  });

  it("rests longer after a set with fewer reps than last time, and says why", async () => {
    await startAfter([
      { amount: 10, loadKg: 60 },
      { amount: 10, loadKg: 60 },
    ]);
    await log(1, "60", "8");
    // The prescribed 2m 30s and a quarter more, in steps of 15 seconds.
    expect(footer().getByTestId("rest-timer")).toHaveTextContent(ABOUT_3M_15S);
    expectCaptions(["Longer rest: fewer reps than last time"]);
  });

  it("shows both when load and reps changed, and says which way it went", async () => {
    await startAfter([{ amount: 8, loadKg: 60 }]);
    await log(1, "62.5", "5");
    const cell = screen.getAllByTestId("previous-set")[0];
    expect(within(cell).getByText("+2.5 · −3").props.className).toContain("text-text-muted");
    expect(cell).toHaveProp("accessibilityLabel", expect.stringContaining("now +2.5 kg, −3 reps, worse overall"));
  });

  it("rests longer once the set is noted as one to failure", async () => {
    const api = await startAfter([{ amount: 8, loadKg: 60 }]);
    await log(1, "60", "8");
    expect(footer().getByTestId("rest-timer")).toHaveTextContent(ABOUT_2M_30S);
    await press("Options set 1 Bench Press");
    await fireEvent.press(screen.getByRole("radio", { name: "RIR 0 set 1 Bench Press" }));
    expect(footer().getByTestId("rest-timer")).toHaveTextContent(ABOUT_3M_15S);
    expectCaptions(["Longer rest: set to failure"]);
    await fireEvent.press(screen.getByRole("radio", { name: "RIR 3 set 1 Bench Press" }));
    expect(footer().getByTestId("rest-timer")).toHaveTextContent(ABOUT_2M_30S);
    // A rest that was skipped does not begin again.
    await fireEvent.press(footer().getByRole("button", { name: "Skip rest" }));
    await fireEvent.press(screen.getByRole("radio", { name: "RIR 0 set 1 Bench Press" }));
    expect(api.getUnfinishedSession()!.rest).toBeNull();
  });

  it("rests as prescribed after a set as planned, and says nothing of it", async () => {
    await startAfter([{ amount: 8, loadKg: 60 }]);
    await log(1, "60", "8");
    expect(footer().getByTestId("rest-timer")).toHaveTextContent(ABOUT_2M_30S);
    expectCaptions([]);
  });

  it("names a Personal Record below the set that is one, as soon as it is logged", async () => {
    await startAfter([{ amount: 8, loadKg: 60 }]);
    await log(1, "60", "8");
    expect(screen.queryByTestId("set-personal-record")).toBeNull();
    await log(2, "65", "8");
    expect(screen.getByTestId("set-personal-record")).toHaveAccessibleName(/^Personal Record/);
  });

  it("keeps the sets done and the volume against last time's same sets above the tables", async () => {
    await startAfter([
      { amount: 8, loadKg: 60 },
      { amount: 8, loadKg: 60 },
    ]);
    expect(screen.getByTestId("session-sets")).toHaveAccessibleName("0 of 6 sets");
    expect(screen.queryByTestId("session-ahead")).toBeNull();
    await log(1, "60", "10");
    expect(screen.getByTestId("session-sets")).toHaveAccessibleName("1 of 6 sets");
    expect(screen.getByTestId("session-ahead")).toHaveAccessibleName("+120 kg vs last time");
    await log(2, "60", "6");
    expect(screen.getByTestId("session-ahead")).toHaveAccessibleName("level with last time");
  });

  it("has no strip on a finished Session", async () => {
    const { api, upper } = setup();
    trainOnce(api, upper.id);
    await open(api, api.listSessions()[0].id);
    expect(screen.queryByTestId("session-progress")).toBeNull();
  });
});
