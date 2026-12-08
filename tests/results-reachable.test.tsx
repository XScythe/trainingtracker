import { fireEvent, render, screen, within } from "@testing-library/react-native";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { ExercisePicker } from "../src/components/ExercisePicker";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";

// The controls above a searchable list of Exercises scroll with its results, so that on a small screen with the keyboard
// open they cannot squeeze the results out of reach. Jest lays nothing out: this checks which view scrolls what, and
// `.maestro/exercise-library.yaml` taps a result with the keyboard open on a 320×640 emulator.

jest.mock("expo-router", () => {
  const { Pressable } = jest.requireActual("react-native");
  return { Link: ({ children }: { children: React.ReactElement }) => <Pressable>{children}</Pressable>, useFocusEffect: () => undefined };
});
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
  ]);
  api.createGymProfile(presetSettings("commercial"));
  return api;
};
const show = (api: AppDataApi, element: React.ReactElement) => render(<AppDataProvider api={api}>{element}</AppDataProvider>);
const list = () => within(screen.getByTestId("exercise-list"));

describe("Exercise Library", () => {
  it("scrolls everything above the footer as one list", async () => {
    await show(newApi(), <ExerciseLibraryScreen />);
    expect(screen.getByTestId("screen-body").children).toEqual([screen.getByTestId("exercise-list")]);
    expect(list().getByLabelText("Search exercises")).toBeTruthy();
    for (const name of ["Muscle quadriceps", "Equipment barbell", "Equipment machine"])
      expect(list().getByRole("checkbox", { name })).toBeTruthy();
    for (const name of ["Show all exercises", "Show Excluded Exercises"]) expect(list().getByRole("switch", { name })).toBeTruthy();
    expect(list().getByText("2 exercises")).toBeTruthy();
    expect(list().getAllByTestId("exercise-row")).toHaveLength(2);
  });

  it("keeps the search field it is typed into, with filtered, excluded and no results", async () => {
    const api = newApi();
    api.excludeExercise("hack");
    await show(api, <ExerciseLibraryScreen />);
    const search = screen.getByLabelText("Search exercises");
    for (const text of ["squat", "nothing like this", "hack"]) {
      await fireEvent.changeText(search, text);
      expect(screen.getByLabelText("Search exercises")).toBe(search);
    }
    await fireEvent.press(screen.getByRole("switch", { name: "Show Excluded Exercises" }));
    expect(screen.getByLabelText("Search exercises")).toBe(search);
    expect(list().getByRole("button", { name: "Restore Hack Squat" })).toBeTruthy();
  });
});

describe("Exercise picker", () => {
  it("scrolls its search field and switch with the results, under a title that stays", async () => {
    await show(newApi(), <ExercisePicker onPick={() => {}} onCancel={() => {}} />);
    const body = screen.getByTestId("screen-body");
    expect(body.children).toHaveLength(2);
    expect(body.children[1]).toBe(screen.getByTestId("exercise-list"));
    expect(list().queryByRole("button", { name: "Cancel" })).toBeNull();
    const search = list().getByLabelText("Search exercises");
    expect(list().getByRole("switch", { name: "Show all exercises" })).toBeTruthy();
    expect(list().getAllByTestId("picker-exercise")).toHaveLength(2);
    await fireEvent.changeText(search, "hack");
    expect(screen.getByLabelText("Search exercises")).toBe(search);
  });
});
