import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { DeviceEventEmitter, TextInput } from "react-native";
import EditExerciseRoute from "../app/(tabs)/(train)/exercises/edit/[id]";
import NewCustomExerciseRoute from "../app/(tabs)/(train)/exercises/new";
import EditGymProfileRoute from "../app/(tabs)/(train)/gym-profiles/[id]";
import EditProgramRoute from "../app/(tabs)/(train)/programs/[id]";
import NewWeighInRoute from "../app/(tabs)/(body)/weigh-ins/new";
import EditWorkoutTemplateRoute from "../app/(tabs)/(train)/workout-templates/[id]/index";
import { AddCardioLogScreen } from "../src/components/AddCardioLogScreen";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { BugReportScreen } from "../src/components/BugReportScreen";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { ExercisePicker } from "../src/components/ExercisePicker";
import { GymProfileGate } from "../src/components/GymProfileGate";
import { HistorySessionScreen } from "../src/components/HistorySessionScreen";
import { ProgramsScreen } from "../src/components/ProgramsScreen";
import { SessionScreen } from "../src/components/SessionScreen";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";

// The keyboard covers the app without resizing it, so a screen ends above the open keyboard: its footer's action stays in
// reach, and whatever scrolls in it, such as the results under a search field, can be scrolled above the keyboard however
// little there is. Jest lays nothing out, so that a result or an action is then really tapped is for the emulator:
// `.maestro/keyboard-footer.yaml`, `exercise-library.yaml`, `exercise-search-keyboard.yaml` and `program-builder.yaml`.

const mockRoute = { id: "" };

jest.mock("expo-router", () => {
  const { Pressable } = jest.requireActual("react-native");
  return {
    Link: ({ children }: { children: React.ReactElement }) => <Pressable>{children}</Pressable>,
    useLocalSearchParams: () => mockRoute,
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }),
    useFocusEffect: () => undefined,
    Stack: { Screen: () => null },
  };
});
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));
jest.mock("../src/components/exercisePhoto", () => ({ pickExercisePhoto: async () => null }));
jest.setTimeout(60000);

const exercise = (id: string, name: string, equipment: string): BundledExercise => ({
  id,
  name,
  equipment,
  level: null,
  category: "strength",
  primaryMuscles: ["quadriceps"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "squat",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
});
const newApi = () => {
  const api = createAppDataApi(openTestDatabase(), [
    exercise("squat", "Barbell Squat", "barbell"),
    exercise("hack", "Hack Squat", "machine"),
    { ...exercise("rower", "Rower", "machine"), movementPattern: "cardio", loadType: "distance" },
  ]);
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("commercial"));
  return api;
};
const show = (api: AppDataApi, element: React.ReactElement) => render(<AppDataProvider api={api}>{element}</AppDataProvider>);
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

const keyboard = (event: "keyboardDidShow" | "keyboardDidHide", height = 0) =>
  act(() => {
    DeviceEventEmitter.emit(event, { endCoordinates: { height, screenX: 0, screenY: 640 - height, width: 320 } });
  });
afterEach(() => keyboard("keyboardDidHide"));
/** The screen's root, and the style of one that leaves `height` below itself for the keyboard. */
const root = () => screen.getByTestId("screen");
const room = (height: number) => ({ paddingBottom: height });

/** A Workout Template with one Exercise Slot, and a finished Session of it with one Set Log. */
const planned = () => {
  const api = newApi();
  const program = api.createProgram({ name: "Legs", goalProfile: "Strength" });
  const template = api.addWorkoutTemplate(program.id, "Lower A");
  api.addExerciseSlot(template.id, "squat");
  const session = api.startSession({ workoutTemplateId: template.id });
  api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: 2 });
  api.finishSession(session.id);
  return { api, program, template, session };
};

type Case = { name: string; open: () => Promise<unknown>; field: string; action: string };

/** Every screen with a footer and a field to type into, but for the live Session, below. */
const FOOTERS: Case[] = [
  {
    name: "Exercise picker, with one gathered",
    open: async () => {
      await show(newApi(), <ExercisePicker here={[]} onPick={() => {}} />);
      await press("Select Hack Squat");
    },
    field: "Search exercises",
    action: "Add 1 Exercise",
  },
  {
    name: "Programs, with the new Program's form",
    open: async () => {
      await show(newApi(), <ProgramsScreen />);
      await press("New Program");
    },
    field: "Program name",
    action: "Create Program",
  },
  {
    name: "new Custom Exercise",
    open: () => show(newApi(), <NewCustomExerciseRoute />),
    field: "Name",
    action: "Create Custom Exercise",
  },
  {
    name: "Exercise editor",
    open: () => {
      mockRoute.id = "squat";
      return show(newApi(), <EditExerciseRoute />);
    },
    field: "Notes",
    action: "Save",
  },
  {
    name: "Gym Profile editor",
    open: () => {
      const api = newApi();
      mockRoute.id = String(api.listGymProfiles()[0].id);
      return show(api, <EditGymProfileRoute />);
    },
    field: "Plate pairs",
    action: "Save",
  },
  {
    name: "first Gym Profile",
    open: async () => {
      const api = createAppDataApi(openTestDatabase(), []);
      api.setWeightUnit("kg");
      await show(api, <GymProfileGate>{null}</GymProfileGate>);
      await press("Home dumbbells");
    },
    field: "Name",
    action: "Save and continue",
  },
  {
    name: "new Weigh-in",
    open: () => show(newApi(), <NewWeighInRoute />),
    field: "Weight (kg)",
    action: "Save Weigh-in",
  },
  {
    name: "add cardio",
    open: async () => {
      const api = newApi();
      await show(api, <AddCardioLogScreen sessionId={api.startSession().id} />);
      await press("Rower");
    },
    field: "Duration (min) Rower",
    action: "Add Cardio Log",
  },
  {
    name: "bug report",
    open: () => show(newApi(), <BugReportScreen />),
    field: "What went wrong?",
    action: "Open GitHub issue",
  },
  {
    name: "a past Session's Set Log being edited",
    open: async () => {
      const { api, session } = planned();
      await show(api, <HistorySessionScreen sessionId={session.id} />);
      await press("Edit set 1 Barbell Squat");
    },
    field: "Reps set 1 Barbell Squat",
    action: "Save set 1 Barbell Squat",
  },
];

describe.each(FOOTERS)("$name with the keyboard over it", ({ open, field, action }) => {
  it("ends above the keyboard, its footer's action with it, only while it is open", async () => {
    await open();
    expect(root()).toHaveStyle(room(0));
    await type(field, "1");
    await keyboard("keyboardDidShow", 235);
    expect(root()).toHaveStyle(room(235));
    expect(within(screen.getByTestId("screen-footer")).getByRole("button", { name: action })).toBeTruthy();
    // An emoji or number panel changes the height while the keyboard stays open.
    await keyboard("keyboardDidShow", 300);
    expect(root()).toHaveStyle(room(300));
    await keyboard("keyboardDidHide");
    expect(root()).toHaveStyle(room(0));
  });

  it("ends above a keyboard that was already up, for a field in focus", async () => {
    await keyboard("keyboardDidShow", 235);
    const focused = jest.spyOn(TextInput.State, "currentlyFocusedInput").mockReturnValue(Object.create(null));
    await open();
    focused.mockRestore();
    expect(root()).toHaveStyle(room(235));
  });
});

// What the Program Builder asks for is typed into a sheet. Jest lays nothing out, so what is checked here is that what is
// typed is submitted by the sheet's action whatever the keyboard does; that the action is then on screen to be tapped is
// for the emulator: `.maestro/keyboard-footer.yaml`.
const SHEETS = [
  {
    name: "Program editor, a name sheet",
    open: async () => {
      const { api, program } = planned();
      mockRoute.id = program.id;
      await show(api, <EditProgramRoute />);
      await press("Add Workout Template");
      return () => api.listWorkoutTemplates(program.id).map((t) => t.name);
    },
    field: "Workout Template name",
    typed: "Upper A",
    action: "Add",
    saved: ["Lower A", "Upper A"],
  },
  {
    name: "Workout Template editor, a Set Prescription sheet",
    open: async () => {
      const { api, template } = planned();
      mockRoute.id = template.id;
      await show(api, <EditWorkoutTemplateRoute />);
      await press("Barbell Squat");
      return () => api.listExerciseSlots(template.id).map((s) => String(s.sets));
    },
    field: "Sets",
    typed: "5",
    action: "Save Set Prescription",
    saved: ["5"],
  },
];
/** What the keyboard does between the sheet opening and its action being pressed. */
const KEYBOARDS: [state: string, before: number[], after: (number | null)[]][] = [
  ["hidden", [], []],
  ["open", [], [235]],
  ["grown, as for an emoji panel", [], [235, 300]],
  ["hidden again", [], [235, 300, null]],
  ["up before the sheet", [235], []],
];
const SHEET_CASES = SHEETS.flatMap((sheet) => KEYBOARDS.map(([state, before, after]) => ({ ...sheet, state, before, after })));

describe.each(SHEET_CASES)("$name, keyboard $state", ({ open, field, typed, action, saved, before, after }) => {
  it("submits what is typed and closes", async () => {
    for (const height of before) await keyboard("keyboardDidShow", height);
    const stored = await open();
    await type(field, typed);
    for (const height of after) await keyboard(height === null ? "keyboardDidHide" : "keyboardDidShow", height ?? 0);
    expect(screen.getByLabelText(field)).toHaveDisplayValue(typed);
    await press(action);
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
    expect(stored()).toEqual(saved);
  });
});

describe("the live Session", () => {
  // The sets are typed in the table itself, so the screen ends above the keyboard like any other, its slim footer with it.
  it("ends above the keyboard, the button that logs the next set with it", async () => {
    const api = newApi();
    const { template } = (() => {
      const program = api.createProgram({ name: "Legs", goalProfile: "Strength" });
      const lower = api.addWorkoutTemplate(program.id, "Lower A");
      api.addExerciseSlot(lower.id, "squat");
      return { template: lower };
    })();
    await show(api, <SessionScreen sessionId={api.startSession({ workoutTemplateId: template.id }).id} />);
    await keyboard("keyboardDidShow", 235);
    expect(root()).toHaveStyle(room(235));
    expect(within(screen.getByTestId("screen-footer")).getByTestId("log-next-set")).toBeTruthy();
  });
});

describe("Exercise Library with the keyboard open", () => {
  it("narrows its results as they are searched, and keeps what is typed", async () => {
    const api = newApi();
    api.excludeExercise("hack");
    await show(api, <ExerciseLibraryScreen />);
    await keyboard("keyboardDidShow", 235);
    for (const [text, count] of [
      ["squat", 1],
      ["nothing like this", 0],
      ["hack", 0],
    ] as const) {
      await type("Search exercises", text);
      expect(screen.getByLabelText("Search exercises")).toHaveDisplayValue(text);
      expect(screen.queryAllByTestId("exercise-row")).toHaveLength(count);
    }
    await press("Filters");
    await fireEvent.press(screen.getByRole("switch", { name: "Show Excluded Exercises" }));
    expect(screen.getByRole("switch", { name: "Show Excluded Exercises" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Restore Hack Squat" })).toBeTruthy();
  });
});

describe("Exercise picker with the keyboard open", () => {
  it("ends above the keyboard and picks a single result", async () => {
    const onPick = jest.fn();
    await show(newApi(), <ExercisePicker here={[]} onPick={onPick} />);
    expect(root()).toHaveStyle(room(0));
    await type("Search exercises", "hack");
    await keyboard("keyboardDidShow", 235);
    expect(root()).toHaveStyle(room(235));
    expect(screen.queryByRole("button", { name: "Add Barbell Squat" })).toBeNull();
    await press("Add Hack Squat");
    expect(onPick).toHaveBeenCalledWith(["hack"]);
  });
});
