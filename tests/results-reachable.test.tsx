import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { DeviceEventEmitter } from "react-native";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { ExercisePicker } from "../src/components/ExercisePicker";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";

// On a small screen the results of a searchable list of Exercises stay reachable with the keyboard open: the controls
// above them scroll with them, and, as the keyboard covers the app without resizing it, the list ends in room as high as
// the keyboard, so even a single result can be scrolled above it. Jest lays nothing out: this checks which view scrolls
// what and how much room it ends in. `.maestro/exercise-library.yaml` and `.maestro/exercise-search-keyboard.yaml` tap
// a result with the keyboard open on a 320×640 emulator.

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

const keyboard = (event: "keyboardDidShow" | "keyboardDidHide", height = 0) =>
  act(() => {
    DeviceEventEmitter.emit(event, { endCoordinates: { height, screenX: 0, screenY: 640 - height, width: 320 } });
  });
const roomBelowResults = () => {
  // internals-ok: Jest lays nothing out, so the room the list ends in is only readable from its style.
  const style = screen.getByTestId("exercise-list").props.contentContainerStyle as { paddingBottom?: number } | undefined;
  return style?.paddingBottom ?? 0;
};

describe.each([
  ["Exercise Library", () => <ExerciseLibraryScreen />],
  ["Exercise picker", () => <ExercisePicker onPick={() => {}} onCancel={() => {}} />],
])("%s with the keyboard over it", (_, element) => {
  afterEach(() => keyboard("keyboardDidHide"));

  it("ends its list in room as high as the keyboard, however few the results, and only while it is open", async () => {
    await show(newApi(), element());
    expect(roomBelowResults()).toBe(0);
    for (const search of ["", "hack", "nothing like this"]) {
      await fireEvent.changeText(screen.getByLabelText("Search exercises"), search);
      await keyboard("keyboardDidShow", 235);
      expect(roomBelowResults()).toBe(235);
    }
    // An emoji or number panel changes the height while the keyboard stays open.
    await keyboard("keyboardDidShow", 300);
    expect(roomBelowResults()).toBe(300);
    await keyboard("keyboardDidHide");
    expect(roomBelowResults()).toBe(0);
  });

  it("has that room when it opens over a keyboard already up", async () => {
    await keyboard("keyboardDidShow", 235);
    await show(newApi(), element());
    expect(roomBelowResults()).toBe(235);
  });
});
