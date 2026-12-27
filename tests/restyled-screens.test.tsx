import { fireEvent, render, screen, within } from "@testing-library/react-native";
import EditExerciseRoute from "../app/(tabs)/(train)/exercises/edit/[id]";
import NewCustomExerciseRoute from "../app/(tabs)/(train)/exercises/new";
import EditGymProfileRoute from "../app/(tabs)/(train)/gym-profiles/[id]";
import TrainScreen from "../app/(tabs)/(train)/index";
import EditProgramRoute from "../app/(tabs)/(train)/programs/[id]";
import AddExerciseRoute from "../app/(tabs)/(train)/workout-templates/[id]/add-exercise";
import EditWorkoutTemplateRoute from "../app/(tabs)/(train)/workout-templates/[id]/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { EditWeighInScreen } from "../src/components/EditWeighInScreen";
import { ExerciseDetailScreen } from "../src/components/ExerciseDetailScreen";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { GymProfileGate } from "../src/components/GymProfileGate";
import { GymProfilesScreen } from "../src/components/GymProfilesScreen";
import { HistorySessionScreen } from "../src/components/HistorySessionScreen";
import { NewProgramScreen } from "../src/components/NewProgramScreen";
import { ProgramsScreen } from "../src/components/ProgramsScreen";
import { UnitsGate } from "../src/components/UnitsGate";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { GOAL_PROFILES } from "../src/domain/program";
import { renderedText, textProblems } from "./support/rendered-text";
import { kg } from "../src/domain/units";

// Every screen restyled to the style guide, in the states that draw something different: all its text is in an allowed
// color pair with a font family and a size of the type scale, and its primary action sits in the footer.

const mockRoute = { id: "" };

jest.mock("expo-router", () => {
  const { Pressable } = jest.requireActual("react-native");
  return {
    Link: ({ children }: { children: React.ReactElement }) => <Pressable>{children}</Pressable>,
    useLocalSearchParams: () => mockRoute,
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
    useFocusEffect: () => undefined,
    // The system hides its header: the app's own draws what stands at its end.
    Stack: {
      Screen: ({ options }: { options: { headerRight?: (props: object) => React.ReactNode } }) => options.headerRight?.({}) ?? null,
    },
    useSegments: () => [],
    useGlobalSearchParams: () => ({}),
  };
});
jest.mock("../src/components/exercisePhoto", () => ({ pickExercisePhoto: async () => null }));
jest.setTimeout(60000);

const exercise = (id: string, name: string, equipment: string | null): BundledExercise => ({
  id,
  name,
  equipment,
  level: null,
  category: "strength",
  primaryMuscles: ["quadriceps"],
  secondaryMuscles: ["glutes"],
  instructions: ["Stand tall."],
  movementPattern: "squat",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: ["Brace"],
});

const newApi = () =>
  createAppDataApi(
    openTestDatabase(),
    [exercise("squat", "Barbell Squat", "barbell"), exercise("hack", "Hack Squat", "machine"), exercise("goblet", "Goblet Squat", null)],
    { squat: [1, 2] },
  );

/** A Program with a Workout Template of three Exercise Slots, the first two a Superset, and a Gym Profile. */
const planned = () => {
  const api = newApi();
  api.createGymProfile({ ...presetSettings("commercial"), name: "Garage" });
  const program = api.createProgram({ name: "Legs", goalProfile: "Strength" });
  const template = api.addWorkoutTemplate(program.id, "Lower A");
  const slots = ["squat", "hack", "goblet"].map((id) => api.addExerciseSlot(template.id, id));
  api.groupSuperset(template.id, [slots[0].id, slots[1].id]);
  return { api, program, template };
};

const show = (api: AppDataApi, element: React.ReactElement) => render(<AppDataProvider api={api}>{element}</AppDataProvider>);
const press = (name: string, role: "button" | "radio" | "checkbox" = "button") => fireEvent.press(screen.getByRole(role, { name }));
/** What is wrong with the text on screen; a screen that drew none is wrong too. */
const styleProblems = () => (renderedText().length > 0 ? textProblems() : ["no text on screen"]);
const expectPrimary = (name: string, role: "button" | "link" = "button") =>
  expect(within(screen.getByTestId("screen-footer")).getByRole(role, { name })).toBeTruthy();
/** What each text reading `shown` is drawn on. */
const backgroundsOf = (shown: string) =>
  renderedText()
    .filter((text) => text.shown === shown)
    .map((text) => text.background);
/** The classes of the round button of this name, whose icon is no text. */
const iconGround = (name: string | RegExp) => String(screen.getByRole("button", { name }).props.className).split(" ");
/** In the footer, and drawn as the screen's one accent action. */
const expectAccent = (name: string) => {
  expectPrimary(name);
  expect(backgroundsOf(name)).toEqual(["accent"]);
};
/** The color of each text reading `shown`, top to bottom. */
const colorsOf = (shown: string) =>
  renderedText()
    .filter((text) => text.shown === shown)
    .map((text) => text.color);

describe("onboarding", () => {
  it("asks for units", async () => {
    await show(newApi(), <UnitsGate>{null}</UnitsGate>);
    expect(styleProblems()).toEqual([]);
    expectPrimary("Continue");
  });

  it("offers the presets, then the first Gym Profile", async () => {
    await show(newApi(), <GymProfileGate>{null}</GymProfileGate>);
    expect(styleProblems()).toEqual([]);
    await press("Blank");
    expect(styleProblems()).toEqual([]);
    expectPrimary("Save and continue");
  });

  it("ends with a suggested Starter Program", async () => {
    const api = newApi();
    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("beginner");
    await show(api, <GymProfileGate>{null}</GymProfileGate>);
    await press("Commercial gym");
    await press("Skip");
    expect(styleProblems()).toEqual([]);
    expectPrimary("Accept");
  });
});

describe("Gym Profiles", () => {
  it("list, and offer the presets for a new one", async () => {
    const { api } = planned();
    api.createGymProfile(presetSettings("blank"));
    await show(api, <GymProfilesScreen />);
    expect(styleProblems()).toEqual([]);
    expectPrimary("New Gym Profile");
    await press("New Gym Profile");
    expect(styleProblems()).toEqual([]);
  });

  it("edit, with Save in the footer", async () => {
    const { api } = planned();
    mockRoute.id = String(api.listGymProfiles()[0].id);
    await show(api, <EditGymProfileRoute />);
    expect(styleProblems()).toEqual([]);
    expectPrimary("Save");
  });

  it("report an unknown one", async () => {
    mockRoute.id = "999";
    await show(newApi(), <EditGymProfileRoute />);
    expect(styleProblems()).toEqual([]);
  });
});

describe("Exercise library", () => {
  it("lists, filters and offers a new Custom Exercise", async () => {
    const { api } = planned();
    api.excludeExercise("hack");
    await show(api, <ExerciseLibraryScreen />);
    await press("Muscle quadriceps", "checkbox");
    expect(styleProblems()).toEqual([]);
    await press("Filters");
    expect(styleProblems()).toEqual([]);
    await fireEvent.press(screen.getByLabelText("Show Excluded Exercises"));
    await fireEvent.press(screen.getByRole("button", { name: /^Show \d+ Exercises?$/ }));
    expect(styleProblems()).toEqual([]);
    expect(screen.getByRole("button", { name: "Filters, 1 on" })).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Search exercises"), "nothing like this");
    expect(styleProblems()).toEqual([]);
  });

  it.each(["squat", "goblet", "nope"])("shows the detail of %s", async (id) => {
    const { api } = planned();
    api.excludeExercise("goblet");
    await show(api, <ExerciseDetailScreen exerciseId={id} />);
    expect(styleProblems()).toEqual([]);
  });

  it("creates a Custom Exercise, with its problems", async () => {
    await show(newApi(), <NewCustomExerciseRoute />);
    await press("Create Custom Exercise");
    expect(styleProblems()).toEqual([]);
    expectPrimary("Create Custom Exercise");
  });

  it.each(["squat", "nope"])("edits %s", async (id) => {
    mockRoute.id = id;
    await show(newApi(), <EditExerciseRoute />);
    expect(styleProblems()).toEqual([]);
  });

  it("gathers several Exercises, added from the footer", async () => {
    const { api, template } = planned();
    mockRoute.id = template.id;
    await show(api, <AddExerciseRoute />);
    await press("Select Hack Squat");
    expect(styleProblems()).toEqual([]);
    expectPrimary("Add 1 Exercise");
  });

  it.each(["", "squat", "nothing like this"])("picks an Exercise (search %j)", async (search) => {
    const { api, template } = planned();
    mockRoute.id = template.id;
    await show(api, <AddExerciseRoute />);
    await fireEvent.changeText(screen.getByLabelText("Search exercises"), search);
    expect(styleProblems()).toEqual([]);
  });
});

describe("Program Builder", () => {
  it("lists no Programs, and creates one from the footer", async () => {
    await show(newApi(), <ProgramsScreen />);
    expect(styleProblems()).toEqual([]);
    expectPrimary("New Program");
    await screen.unmount();
    await show(newApi(), <NewProgramScreen />);
    expect(styleProblems()).toEqual([]);
    expectPrimary("Create Program");
  });

  it("lists Programs, and what a Program's ⋮ opens", async () => {
    await show(planned().api, <ProgramsScreen />);
    expect(styleProblems()).toEqual([]);
    await press("More options Legs");
    expect(styleProblems()).toEqual([]);
    await press("Rename Legs");
    expect(styleProblems()).toEqual([]);
    expect(backgroundsOf("Save name")).toEqual(["accent"]);
  });

  it("edits a Program, with Add Workout Template the accent action in the footer and its sheets drawn in the style guide", async () => {
    const { api, program } = planned();
    mockRoute.id = program.id;
    await show(api, <EditProgramRoute />);
    expect(styleProblems()).toEqual([]);
    expectAccent("Add Workout Template");
    await press("Add Workout Template");
    expect(styleProblems()).toEqual([]);
    await press("Close");
    await press("More options Lower A");
    expect(styleProblems()).toEqual([]);
    await press("Rename Lower A");
    expect(styleProblems()).toEqual([]);
    expect(backgroundsOf("Save name")).toEqual(["accent"]);
    await press("Close");
    await press("Goal Profile: Strength");
    expect(styleProblems()).toEqual([]);
  });

  it("shows the undo snackbar of a delete in the footer, above the primary action", async () => {
    const { api, program } = planned();
    mockRoute.id = program.id;
    await show(api, <EditProgramRoute />);
    await press("More options Lower A");
    await press("Delete Lower A");
    expect(styleProblems()).toEqual([]);
    expectPrimary("Undo");
    expectAccent("Add Workout Template");
    expect(backgroundsOf("Undo")).not.toContain("accent");
  });

  it.each(GOAL_PROFILES)("keeps Add Workout Template in the footer of an empty %s Program", async (goalProfile) => {
    const api = newApi();
    mockRoute.id = api.createProgram({ name: "P", goalProfile }).id;
    await show(api, <EditProgramRoute />);
    expectAccent("Add Workout Template");
    expect(within(screen.getByTestId("screen-body")).queryByRole("button", { name: "Add Workout Template" })).toBeNull();
    expect(styleProblems()).toEqual([]);
  });

  it.each(["program", "workout template"])("reports an unknown %s", async (kind) => {
    mockRoute.id = "nope";
    await show(newApi(), kind === "program" ? <EditProgramRoute /> : <EditWorkoutTemplateRoute />);
    expect(styleProblems()).toEqual([]);
  });

  it("edits a Workout Template's rows, ⋮ menus, Superset and Set Prescription sheet", async () => {
    const { api, template } = planned();
    mockRoute.id = template.id;
    await show(api, <EditWorkoutTemplateRoute />);
    expect(styleProblems()).toEqual([]);
    expectPrimary("Add Exercise");
    await press("More options Goblet Squat");
    expect(styleProblems()).toEqual([]);
    await press("Close");
    await press("Goblet Squat");
    expect(styleProblems()).toEqual([]);
    expect(backgroundsOf("Save Set Prescription")).toEqual(["accent"]);
    await fireEvent.changeText(screen.getByLabelText("Sets"), "0");
    expect(styleProblems()).toEqual([]);
  });

  it("starts an empty Workout Template", async () => {
    const api = newApi();
    mockRoute.id = api.addWorkoutTemplate(api.createProgram({ name: "P", goalProfile: "Strength" }).id, "Upper A").id;
    await show(api, <EditWorkoutTemplateRoute />);
    expect(styleProblems()).toEqual([]);
    expectPrimary("Add Exercise");
  });
});

// The style guide keeps the danger variant for what destroys data: a deletion, the stored edits of an Exercise, a saved photo.
describe("what destroys data is drawn in the danger color", () => {
  it("Reset to original, which deletes a bundled Exercise's edits", async () => {
    const api = newApi();
    api.updateExercise("squat", { ...api.getExercise("squat")!, name: "High-Bar Squat" });
    await show(api, <ExerciseDetailScreen exerciseId="squat" />);
    await press("More options High-Bar Squat");
    expect(colorsOf("Reset to original")).toEqual(["danger"]);
  });

  it("Remove photo, which clears a Custom Exercise's photo, once one is saved", async () => {
    const api = newApi();
    mockRoute.id = api.createCustomExercise({ ...api.getExercise("squat")!, name: "Belt Squat", photoUri: "file:///belt.jpg" }).id;
    await show(api, <EditExerciseRoute />);
    expect(colorsOf("Remove photo")).toEqual(["danger"]);
  });

  it("Delete, on a Gym Profile", async () => {
    const { api } = planned();
    api.createGymProfile(presetSettings("blank"));
    await show(api, <GymProfilesScreen />);
    await press(`More options ${api.listGymProfiles()[0].name}`);
    expect(colorsOf("Delete")).toEqual(["danger"]);
  });

  it("Delete, on a Program", async () => {
    await show(planned().api, <ProgramsScreen />);
    await press("More options Legs");
    expect(colorsOf("Delete")).toEqual(["danger"]);
  });

  it("Delete, on a Workout Template", async () => {
    const { api, program } = planned();
    mockRoute.id = program.id;
    await show(api, <EditProgramRoute />);
    await press("More options Lower A");
    expect(colorsOf("Delete")).toEqual(["danger"]);
  });

  it("Delete, on an Exercise Slot", async () => {
    const { api, template } = planned();
    mockRoute.id = template.id;
    await show(api, <EditWorkoutTemplateRoute />);
    await press("More options Goblet Squat");
    expect(colorsOf("Delete")).toEqual(["danger"]);
  });

  it("Delete, on a Weigh-in, and its confirmation", async () => {
    const api = newApi();
    const weighIn = api.addWeighIn({ weightKg: kg(80), recordedAt: Date.now() });
    await show(api, <EditWeighInScreen weighInId={weighIn.id} />);
    expect(colorsOf("Delete")).toEqual(["danger"]);
    await press("Delete Weigh-in");
    // The one that asked, and the one in the sheet.
    expect(colorsOf("Delete")).toEqual(["danger", "danger"]);
  });

  it("Delete, on a Set Log, and Delete Session with its confirmation", async () => {
    const { api, template } = planned();
    const session = api.startSession({ workoutTemplateId: template.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: 2 });
    api.finishSession(session.id);
    await show(api, <HistorySessionScreen sessionId={session.id} />);
    expect(iconGround(/^Delete set 1 /)).toContain("bg-danger-tonal");
    expect(colorsOf("Delete Session")).toEqual(["danger"]);
    await press("Delete Session");
    // The one that asked, and the one in the sheet.
    expect(colorsOf("Delete Session")).toEqual(["danger", "danger"]);
  });

  it("Discard, on an unfinished Session, in its confirmation: its quiet bin destroys nothing yet", async () => {
    const { api, template } = planned();
    api.startSession({ workoutTemplateId: template.id });
    await show(api, <TrainScreen />);
    expect(iconGround("Discard Lower A")).not.toContain("bg-danger-tonal");
    await press("Discard Lower A");
    expect(colorsOf("Discard Session")).toEqual(["danger"]);
  });
});
