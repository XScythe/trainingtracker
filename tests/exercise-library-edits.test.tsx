import { fireEvent, render, screen } from "@testing-library/react-native";
import EditExerciseRoute from "../app/exercises/edit/[id]";
import NewCustomExerciseRoute from "../app/exercises/new";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ExerciseDetailScreen } from "../src/components/ExerciseDetailScreen";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";

const mockRouter = { back: jest.fn(), replace: jest.fn(), push: jest.fn() };
const mockRoute = { id: "squat" };
const mockPickPhoto = jest.fn<Promise<string | null>, []>();

jest.mock("expo-router", () => {
  const { Pressable } = jest.requireActual("react-native");
  return {
    Link: ({ children }: { children: React.ReactElement }) => <Pressable>{children}</Pressable>,
    useFocusEffect: () => undefined,
    useLocalSearchParams: () => mockRoute,
    useRouter: () => mockRouter,
  };
});
jest.mock("../src/components/exercisePhoto", () => ({ pickExercisePhoto: () => mockPickPhoto() }));
jest.setTimeout(60000);

const exercise = (id: string, name: string, equipment: string, primaryMuscles: string[]): BundledExercise => ({
  id,
  name,
  equipment,
  level: null,
  category: "strength",
  primaryMuscles,
  secondaryMuscles: [],
  instructions: ["Move."],
  movementPattern: "squat",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: ["Brace"],
});

let api: AppDataApi;
beforeEach(() => {
  api = createAppDataApi(openTestDatabase(), [
    exercise("squat", "Barbell Squat", "barbell", ["quadriceps"]),
    exercise("hack", "Hack Squat", "machine", ["quadriceps"]),
    exercise("goblet", "Goblet Squat", "kettlebells", ["quadriceps"]),
  ]);
  jest.clearAllMocks();
});
const wrap = (ui: React.ReactElement) => render(<AppDataProvider api={api}>{ui}</AppDataProvider>);

describe("Excluded Exercises on screen", () => {
  it("are excluded from the detail screen and no longer offered as Alternatives", async () => {
    await wrap(<ExerciseDetailScreen exerciseId="hack" />);
    await fireEvent.press(screen.getByRole("button", { name: "Exclude" }));
    expect(screen.getByText("Excluded: never offered as an Alternative.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Restore" })).toBeTruthy();

    await screen.unmount();
    await wrap(<ExerciseDetailScreen exerciseId="squat" />);
    expect(screen.queryByLabelText("Alternative Hack Squat")).toBeNull();
    expect(screen.getAllByLabelText("Alternative Goblet Squat").length).toBeGreaterThan(0);
  });

  it("are listed by the excluded filter in the library and restored from it", async () => {
    api.excludeExercise("hack");
    await wrap(<ExerciseLibraryScreen />);
    expect(screen.queryByText("Hack Squat")).toBeNull();

    await fireEvent(screen.getByLabelText("Show Excluded Exercises"), "valueChange", true);
    expect(screen.getByText("Hack Squat")).toBeTruthy();
    expect(screen.queryByText("Barbell Squat")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Restore Hack Squat" }));
    expect(screen.queryByText("Hack Squat")).toBeNull();

    await fireEvent(screen.getByLabelText("Show Excluded Exercises"), "valueChange", false);
    expect(screen.getByText("Hack Squat")).toBeTruthy();
    expect(api.getExercise("hack")?.excluded).toBe(false);
  });
});

describe("Custom Exercises on screen", () => {
  it("are created with name, Movement Pattern, muscles, Equipment, Load Type, notes and photo", async () => {
    mockPickPhoto.mockResolvedValue("file:///documents/exercise-photos/sled.jpg");
    await wrap(<NewCustomExerciseRoute />);
    await fireEvent.changeText(screen.getByLabelText("Name"), "Sled Push");
    await fireEvent.press(screen.getByLabelText("Movement pattern carry"));
    await fireEvent.press(screen.getByLabelText("Primary muscles quadriceps"));
    await fireEvent.press(screen.getByLabelText("Equipment pull-up bar"));
    await fireEvent.press(screen.getByLabelText("Load type Distance"));
    await fireEvent(screen.getByLabelText("Unilateral"), "valueChange", true);
    await fireEvent.changeText(screen.getByLabelText("Notes"), "Turf lane");
    await fireEvent.press(screen.getByRole("button", { name: "Add photo" }));
    expect(await screen.findByLabelText("Exercise photo")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Create Custom Exercise" }));

    const [created] = api.listExercises({ search: "sled" });
    expect(created).toMatchObject({
      name: "Sled Push",
      movementPattern: "carry",
      primaryMuscles: ["quadriceps"],
      equipment: "pull-up bar",
      loadType: "distance",
      unilateral: true,
      notes: "Turf lane",
      photoUri: "file:///documents/exercise-photos/sled.jpg",
      custom: true,
    });
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: "/exercises/[id]", params: { id: created.id } });
  });

  it("need a name and a primary muscle", async () => {
    await wrap(<NewCustomExerciseRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Create Custom Exercise" }));
    expect(screen.getByText("Needs a name and a primary muscle.")).toBeTruthy();
    expect(api.listExercises()).toHaveLength(3);
  });

  it("show as custom in the library and in Alternatives, and edit their photo", async () => {
    const created = api.createCustomExercise({
      name: "Belt Squat",
      movementPattern: "squat",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: [],
      equipment: "machine",
      loadType: "external",
      unilateral: false,
      notes: "Pin 4",
      photoUri: "file:///belt.jpg",
    });
    await wrap(<ExerciseLibraryScreen />);
    expect(screen.getByText("quadriceps · machine · custom")).toBeTruthy();
    await screen.unmount();

    await wrap(<ExerciseDetailScreen exerciseId="squat" />);
    expect(screen.getAllByLabelText("Alternative Belt Squat").length).toBeGreaterThan(0);
    await screen.unmount();

    await wrap(<ExerciseDetailScreen exerciseId={created.id} />);
    expect(screen.getByText("Custom Exercise")).toBeTruthy();
    expect(screen.getByText("Pin 4")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reset to original" })).toBeNull();
    await screen.unmount();

    mockRoute.id = created.id;
    await wrap(<EditExerciseRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Remove photo" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(api.getExercise(created.id)?.photoUri).toBeNull();
    expect(mockRouter.back).toHaveBeenCalled();
  });
});

describe("edits to a bundled Exercise on screen", () => {
  it("are saved as overrides and reset to the original from the detail screen", async () => {
    mockRoute.id = "squat";
    await wrap(<EditExerciseRoute />);
    expect(screen.queryByRole("button", { name: "Add photo" })).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Name"), "High-Bar Squat");
    await fireEvent.press(screen.getByLabelText("Equipment machine"));
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(api.getExercise("squat")).toMatchObject({ name: "High-Bar Squat", equipment: "machine", overridden: true });
    await screen.unmount();

    await wrap(<ExerciseDetailScreen exerciseId="squat" />);
    expect(screen.getByText("Bundled Exercise, edited by you")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Reset to original" }));
    expect(screen.getByText("Barbell Squat")).toBeTruthy();
    expect(screen.getByText("Bundled Exercise")).toBeTruthy();
    expect(api.getExercise("squat")?.overridden).toBe(false);
  });

  it("reports an unknown Exercise", async () => {
    mockRoute.id = "nope";
    await wrap(<EditExerciseRoute />);
    expect(screen.getByText("Exercise not found.")).toBeTruthy();
  });
});
