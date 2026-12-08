import { fireEvent, render, screen, within } from "@testing-library/react-native";
import EditExerciseRoute from "../app/exercises/edit/[id]";
import NewCustomExerciseRoute from "../app/exercises/new";
import EditGymProfileRoute from "../app/gym-profiles/[id]";
import EditProgramRoute from "../app/programs/[id]";
import AddExerciseRoute from "../app/workout-templates/[id]/add-exercise";
import EditWorkoutTemplateRoute from "../app/workout-templates/[id]/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ExerciseDetailScreen } from "../src/components/ExerciseDetailScreen";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { GymProfileGate } from "../src/components/GymProfileGate";
import { GymProfilesScreen } from "../src/components/GymProfilesScreen";
import { ProgramsScreen } from "../src/components/ProgramsScreen";
import { UnitsGate } from "../src/components/UnitsGate";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { renderedText, textProblems } from "./support/rendered-text";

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

describe("onboarding", () => {
  it("asks for units", async () => {
    await show(newApi(), <UnitsGate>{null}</UnitsGate>);
    expect(styleProblems()).toEqual([]);
    expectPrimary("Continue");
  });

  it("offers the presets, then the first Gym Profile", async () => {
    await show(newApi(), <GymProfileGate>{null}</GymProfileGate>);
    expect(styleProblems()).toEqual([]);
    await press("Home dumbbells");
    expect(styleProblems()).toEqual([]);
    expectPrimary("Save and continue");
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
    expectPrimary("New Custom Exercise", "link");
    await fireEvent(screen.getByLabelText("Show Excluded Exercises"), "valueChange", true);
    expect(styleProblems()).toEqual([]);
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

  it.each(["", "nothing like this"])("picks an Exercise (search %j)", async (search) => {
    const { api, template } = planned();
    mockRoute.id = template.id;
    await show(api, <AddExerciseRoute />);
    await fireEvent.changeText(screen.getByLabelText("Search exercises"), search);
    expect(styleProblems()).toEqual([]);
  });
});

describe("Program Builder", () => {
  it("lists no Programs, then creates one from the footer", async () => {
    await show(newApi(), <ProgramsScreen />);
    expect(styleProblems()).toEqual([]);
    expectPrimary("New Program");
    await press("New Program");
    expect(styleProblems()).toEqual([]);
    expectPrimary("Create Program");
  });

  it("lists Programs", async () => {
    await show(planned().api, <ProgramsScreen />);
    expect(styleProblems()).toEqual([]);
  });

  it("edits a Program and renames a Workout Template", async () => {
    const { api, program } = planned();
    mockRoute.id = program.id;
    await show(api, <EditProgramRoute />);
    expect(styleProblems()).toEqual([]);
    await press("Rename Lower A");
    expect(styleProblems()).toEqual([]);
  });

  it.each(["program", "workout template"])("reports an unknown %s", async (kind) => {
    mockRoute.id = "nope";
    await show(newApi(), kind === "program" ? <EditProgramRoute /> : <EditWorkoutTemplateRoute />);
    expect(styleProblems()).toEqual([]);
  });

  it("edits a Workout Template's Supersets, selection and Set Prescription", async () => {
    const { api, template } = planned();
    mockRoute.id = template.id;
    await show(api, <EditWorkoutTemplateRoute />);
    expect(styleProblems()).toEqual([]);
    expectPrimary("Add Exercise");
    await press("Select Goblet Squat", "checkbox");
    expect(styleProblems()).toEqual([]);
    await press("Edit Goblet Squat");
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
