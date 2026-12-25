import { fireEvent, render, screen } from "@testing-library/react-native";
import NewCustomExerciseRoute from "../app/(tabs)/(train)/exercises/new";
import EditGymProfileRoute from "../app/(tabs)/(train)/gym-profiles/[id]";
import EditProgramRoute from "../app/(tabs)/(train)/programs/[id]";
import AddExerciseRoute from "../app/(tabs)/(train)/workout-templates/[id]/add-exercise";
import EditWorkoutTemplateRoute from "../app/(tabs)/(train)/workout-templates/[id]/index";
import ProgramsRoute from "../app/(tabs)/(train)/programs/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { createAppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { closeKeyboard, typeWithKeyboardOpen } from "./support/keyboard";

const mockRoute = { id: "" };
const mockNavigate = jest.fn();

jest.mock("react-native/Libraries/Components/ScrollView/ScrollView", () =>
  jest.requireActual("./support/keyboard").keyboardAwareScrollViewModule(),
);
jest.mock("expo-router", () => {
  const { Pressable } = jest.requireActual("react-native");
  return {
    Link: ({ children, href }: { children: React.ReactElement; href: unknown }) => (
      <Pressable onPress={() => mockNavigate(href)}>{children}</Pressable>
    ),
    useLocalSearchParams: () => mockRoute,
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
    useFocusEffect: () => undefined,
    // The navigator's header, which shows the screen's own actions.
    Stack: {
      Screen: ({ options }: { options: { headerRight?: (props: object) => React.ReactNode } }) => options.headerRight?.({}) ?? null,
    },
  };
});
jest.mock("../src/components/exercisePhoto", () => ({ pickExercisePhoto: async () => null }));
jest.setTimeout(60000);

beforeEach(closeKeyboard);
const exercise = (id: string, name: string, equipment: string): BundledExercise => ({
  id,
  name,
  equipment,
  level: null,
  category: "strength",
  primaryMuscles: ["quadriceps"],
  secondaryMuscles: [],
  instructions: ["Move."],
  movementPattern: "squat",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
});
const newApi = () => createAppDataApi(openTestDatabase(), [exercise("squat", "Barbell Squat", "barbell")]);
const renderWith = async (api: ReturnType<typeof newApi>, element: React.ReactElement) =>
  render(<AppDataProvider api={api}>{element}</AppDataProvider>);

describe("Taps with the keyboard open", () => {
  it("reach the Goal Profile and Create Program on the Programs screen", async () => {
    const api = newApi();
    await renderWith(api, <ProgramsRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "New Program" }));
    await typeWithKeyboardOpen(screen.getByLabelText("Program name"), "Upper Lower");
    await fireEvent.press(screen.getByRole("button", { name: "Goal Profile: Hypertrophy" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Strength" }));
    await fireEvent.press(screen.getByRole("button", { name: "Create Program" }));
    expect(api.listPrograms()).toMatchObject([{ name: "Upper Lower", goalProfile: "Strength" }]);
  });

  it("reach the new name and the Goal Profile in the Program editor", async () => {
    const api = newApi();
    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    mockRoute.id = program.id;
    await renderWith(api, <EditProgramRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Rename Program" }));
    await typeWithKeyboardOpen(screen.getByLabelText("Program name"), "Peaking");
    await fireEvent.press(screen.getByRole("button", { name: "Save name" }));
    await closeKeyboard();
    await fireEvent.press(screen.getByRole("button", { name: "Goal Profile: Hypertrophy" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Fat Loss" }));
    expect(api.getProgram(program.id)).toMatchObject({ name: "Peaking", goalProfile: "Fat Loss" });
  });

  it("reach Add Workout Template, Add and Save name in the Program editor", async () => {
    const api = newApi();
    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    mockRoute.id = program.id;
    await renderWith(api, <EditProgramRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Add Workout Template" }));
    await typeWithKeyboardOpen(screen.getByLabelText("Workout Template name"), "Upper A");
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));
    expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Upper A"]);

    await closeKeyboard();
    await fireEvent.press(screen.getByRole("button", { name: "More options Upper A" }));
    await fireEvent.press(screen.getByRole("button", { name: "Rename Upper A" }));
    await typeWithKeyboardOpen(screen.getByLabelText("Workout Template name"), "Push");
    await fireEvent.press(screen.getByRole("button", { name: "Save name" }));
    expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Push"]);
  });

  it("reach the filter chips and result rows in the Exercise Library", async () => {
    const api = createAppDataApi(openTestDatabase(), [
      exercise("squat", "Barbell Squat", "barbell"),
      exercise("hack", "Hack Squat", "machine"),
      exercise("curl", "Machine Curl", "machine"),
    ]);
    await renderWith(api, <ExerciseLibraryScreen />);
    await typeWithKeyboardOpen(screen.getByLabelText("Search exercises"), "squat");
    expect(screen.getAllByTestId("exercise-row")).toHaveLength(2);
    await fireEvent.press(screen.getByRole("button", { name: "Filters" }));
    await fireEvent.press(screen.getByRole("checkbox", { name: "Equipment machine" }));
    await fireEvent.press(screen.getByRole("button", { name: "Show 1 Exercise" }));
    expect(screen.getAllByTestId("exercise-row")).toHaveLength(1);
    await fireEvent.press(screen.getByText("Hack Squat"));
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: "/exercises/[id]", params: { id: "hack" } });
  });

  it("reach the switches, an Excluded Exercise and its Restore in the Exercise Library", async () => {
    const api = createAppDataApi(openTestDatabase(), [exercise("squat", "Barbell Squat", "barbell")]);
    api.createGymProfile(presetSettings("commercial"));
    api.excludeExercise("squat");
    await renderWith(api, <ExerciseLibraryScreen />);
    await typeWithKeyboardOpen(screen.getByLabelText("Search exercises"), "squat");
    await fireEvent.press(screen.getByRole("button", { name: "Filters" }));
    await fireEvent.press(screen.getByRole("switch", { name: "Show Excluded Exercises" }));
    await fireEvent.press(screen.getByRole("button", { name: "Show 1 Exercise" }));
    await fireEvent.press(screen.getByText("Barbell Squat"));
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: "/exercises/[id]", params: { id: "squat" } });
    await fireEvent.press(screen.getByRole("button", { name: "Restore Barbell Squat" }));
    expect(api.getExercise("squat")?.excluded).toBe(false);
  });

  it("reach Add in the Exercise picker and Save Set Prescription in the Workout Template editor", async () => {
    const api = newApi();
    const template = api.addWorkoutTemplate(api.createProgram({ name: "Legs", goalProfile: "Strength" }).id, "Lower A");
    mockRoute.id = template.id;
    await renderWith(api, <AddExerciseRoute />);
    await typeWithKeyboardOpen(screen.getByLabelText("Search exercises"), "squat");
    await fireEvent.press(screen.getByRole("button", { name: "Add Barbell Squat" }));
    expect(api.listExerciseSlots(template.id)).toMatchObject([{ exerciseId: "squat", sets: 3 }]);
    await closeKeyboard();
    await screen.unmount();
    await renderWith(api, <EditWorkoutTemplateRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Barbell Squat" }));
    await typeWithKeyboardOpen(screen.getByLabelText("Sets"), "5");
    await fireEvent.press(screen.getByRole("button", { name: "Save Set Prescription" }));
    expect(api.listExerciseSlots(template.id)).toMatchObject([{ exerciseId: "squat", sets: 5 }]);
  });

  it("reach Save in the Gym Profile editor", async () => {
    const api = newApi();
    const profile = api.createGymProfile({ ...presetSettings("blank"), name: "Garage" });
    mockRoute.id = String(profile.id);
    await renderWith(api, <EditGymProfileRoute />);
    await typeWithKeyboardOpen(screen.getByLabelText("Name"), "Garage gym");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(api.listGymProfiles().find((p) => p.id === profile.id)?.name).toBe("Garage gym");
  });

  it("reach the pickers and Create in the Custom Exercise editor", async () => {
    const api = newApi();
    await renderWith(api, <NewCustomExerciseRoute />);
    await typeWithKeyboardOpen(screen.getByLabelText("Name"), "Sled Push");
    await fireEvent.press(screen.getByRole("button", { name: "Primary muscles: None" }));
    await fireEvent.press(screen.getByLabelText("Primary muscles quadriceps"));
    await fireEvent.press(screen.getByRole("button", { name: "Done" }));
    await fireEvent.press(screen.getByRole("button", { name: "Create Custom Exercise" }));
    expect(api.listExercises({ search: "sled" })).toMatchObject([{ name: "Sled Push" }]);
  });
});
