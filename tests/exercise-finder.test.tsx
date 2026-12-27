import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { BackHandler, DeviceEventEmitter, FlatList } from "react-native";
import AddSessionExerciseRoute from "../app/(tabs)/(train)/sessions/[id]/add-exercise";
import AddExerciseRoute from "../app/(tabs)/(train)/workout-templates/[id]/add-exercise";
import { AddCardioLogScreen } from "../src/components/AddCardioLogScreen";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { ExerciseSearch } from "../src/components/ExerciseSearch";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { kg, km } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";

const mockRouter = { back: jest.fn(), push: jest.fn() };
const mockRoute = { id: "" };
/** What the screen does each time it is come back to. */
const mockOnFocus = new Set<() => void>();
jest.mock("expo-router", () => {
  const { Pressable } = jest.requireActual("react-native");
  const { useEffect } = jest.requireActual("react");
  return {
    Link: ({ children }: { children: React.ReactElement }) => <Pressable>{children}</Pressable>,
    useFocusEffect: (run: () => void) =>
      useEffect(() => {
        mockOnFocus.add(run);
        run();
        return () => mockOnFocus.delete(run);
      }, [run]),
    useLocalSearchParams: () => mockRoute,
    useRouter: () => mockRouter,
  };
});
jest.setTimeout(60000);

const exercise = (id: string, name: string, equipment: string, muscle: string): BundledExercise => ({
  id,
  name,
  equipment,
  level: null,
  category: "strength",
  primaryMuscles: [muscle],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "isolation",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
});

let api: AppDataApi;
beforeEach(() => {
  api = createAppDataApi(openTestDatabase(), [
    exercise("Barbell_Curl", "Barbell Curl", "barbell", "biceps"),
    exercise("Barbell_Squat", "Barbell Squat", "barbell", "quadriceps"),
    exercise("Cable_Twist", "Cable Twist", "cable", "abdominals"),
    exercise("Dumbbell_Bicep_Curl", "Dumbbell Bicep Curl", "dumbbell", "biceps"),
    exercise("Zottman_Curl", "Zottman Curl", "dumbbell", "biceps"),
  ]);
  api.setWeightUnit("kg");
  jest.clearAllMocks();
});
afterEach(() =>
  act(() => {
    DeviceEventEmitter.emit("keyboardDidHide", {});
  }),
);

const show = (ui: React.ReactElement) => render(<AppDataProvider api={api}>{ui}</AppDataProvider>);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));
const search = (text: string) => fireEvent.changeText(screen.getByLabelText("Search exercises"), text);
const openKeyboard = () =>
  act(() => {
    DeviceEventEmitter.emit("keyboardDidShow", { endCoordinates: { height: 300, screenX: 0, screenY: 340, width: 320 } });
  });
const picks = () => screen.queryAllByTestId("picker-exercise").map((row) => String(row.props.accessibilityLabel).replace("Add ", ""));
const SHELVES = ["Done with these last time", "Recent", "Common", "All others"];
const headings = () => SHELVES.filter((name) => screen.queryByRole("header", { name }));
/** A finished Session with a set of each Exercise. */
const did = (...sets: [id: string, load: number, reps: number][]) => {
  const session = api.startSession();
  for (const [id, load, amount] of sets) {
    const added = api.addSessionExercise(session.id, id);
    api.recordSetLog(added.id, { setType: "working", measure: "reps", amount, loadKg: kg(load), rir: null });
  }
  api.finishSession(session.id);
};
const inSession = async (...ids: string[]) => {
  const session = api.startSession();
  for (const id of ids) api.addSessionExercise(session.id, id);
  mockRoute.id = session.id;
  await show(<AddSessionExerciseRoute />);
  return () => api.getSession(session.id)!.exercises.map((e) => e.exerciseId);
};

describe("the Exercise picker before anything is typed", () => {
  it("proposes the common ones to a new user", async () => {
    await inSession();
    expect(headings()).toEqual(["Common", "All others"]);
    expect(picks()).toEqual(["Barbell Squat", "Dumbbell Bicep Curl", "Barbell Curl", "Cable Twist", "Zottman Curl"]);
    expect(screen.getAllByTestId("picker-exercise")[0]).toHaveTextContent(/Quadriceps · barbell$/);
    expect(textProblems()).toEqual([]);
  });

  it("proposes what was done before, with its best set, beginning with what went with today's", async () => {
    did(["Cable_Twist", 20, 12], ["Barbell_Curl", 30, 8]);
    did(["Zottman_Curl", 12.5, 10]);
    await inSession("Cable_Twist");
    expect(headings()).toEqual(["Done with these last time", "Recent", "Common", "All others"]);
    expect(picks()).toEqual(["Barbell Curl", "Zottman Curl", "Barbell Squat", "Dumbbell Bicep Curl", "Cable Twist"]);
    const rows = screen.getAllByTestId("picker-exercise");
    expect(rows[0]).toHaveTextContent(/30 kg × 8 reps/);
    expect(rows[1]).toHaveTextContent(/12\.5 kg × 10 reps/);
    expect(rows[4]).toHaveTextContent(/Already added · Abdominals · cable/);
    expect(textProblems()).toEqual([]);
  });

  it("narrows to a muscle, and lets go of it", async () => {
    await inSession();
    const biceps = () => screen.getByRole("checkbox", { name: "Muscle biceps" });
    await fireEvent.press(biceps());
    expect(biceps()).toBeChecked();
    expect(picks()).toEqual(["Dumbbell Bicep Curl", "Barbell Curl", "Zottman Curl"]);
    await fireEvent.press(biceps());
    expect(picks()).toHaveLength(5);
  });
});

describe("what is the user's own", () => {
  const tile = (name: string) => screen.getByRole("checkbox", { name });

  it("lists the favorites first, and alone", async () => {
    did(["Cable_Twist", 20, 12]);
    api.setFavorite("Zottman_Curl", true);
    await inSession();
    expect(screen.getByRole("header", { name: "Favorites" })).toBeTruthy();
    expect(picks()[0]).toBe("Zottman Curl");
    await fireEvent.press(tile("Favorites"));
    expect(picks()).toEqual(["Zottman Curl"]);
    await fireEvent.press(tile("Recent"));
    expect(picks()).toEqual(["Cable Twist"]);
  });

  it("says how to get a favorite while there is none", async () => {
    await inSession();
    await fireEvent.press(tile("Favorites"));
    expect(screen.getByText("No favorites yet")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("makes one with the star of its row in the library", async () => {
    await show(<ExerciseLibraryScreen />);
    await press("Add Cable Twist to Favorites");
    expect(api.getExercise("Cable_Twist")?.favorite).toBe(true);
    await press("Remove Cable Twist from Favorites");
    expect(api.getExercise("Cable_Twist")?.favorite).toBe(false);
  });

  it("keeps the Equipment and puts the muscle chosen last first the next time", async () => {
    await inSession();
    await fireEvent.press(tile("Muscle abdominals"));
    await press("Filters");
    await fireEvent.press(tile("Equipment cable"));
    await screen.unmount();
    await show(<ExerciseLibraryScreen />);
    expect(screen.getByRole("button", { name: "Filters, 1 on" })).toBeTruthy();
    const muscles = screen.getAllByRole("checkbox", { name: /^Muscle/ }).map((each) => each.props.accessibilityLabel);
    expect(muscles[0]).toBe("Muscle abdominals");
  });
});

describe("gathering several", () => {
  const gather = async (...names: string[]) => {
    for (const name of names) await press(`Select ${name}`);
  };

  it("adds them once and leaves once, however often it is pressed", async () => {
    const added = await inSession();
    await gather("Zottman Curl", "Barbell Squat");
    await search("cable");
    expect(screen.getByTestId("gathered")).toHaveTextContent("Zottman Curl, Barbell Squat");
    await press("Add 2 Exercises");
    await press("Add 2 Exercises");
    expect(added()).toEqual(["Zottman_Curl", "Barbell_Squat"]);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it("adds one Exercise once when its row is pressed twice", async () => {
    const added = await inSession();
    await press("Add Barbell Squat");
    await press("Add Barbell Squat");
    expect(added()).toEqual(["Barbell_Squat"]);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it("lets go of one that was excluded on its page", async () => {
    const added = await inSession();
    await gather("Zottman Curl", "Barbell Squat", "Cable Twist");
    await act(async () => {
      api.excludeExercise("Barbell_Squat");
      for (const run of mockOnFocus) run();
    });
    await press("Add 2 Exercises");
    expect(added()).toEqual(["Zottman_Curl", "Cable_Twist"]);
  });
});

describe("adding cardio", () => {
  const openRower = async () => {
    api = createAppDataApi(openTestDatabase(), [{ ...exercise("Rower", "Rower", "machine", "back"), movementPattern: "cardio" }]);
    api.setWeightUnit("kg");
    const { id } = api.startSession();
    await render(
      <AppDataProvider api={api}>
        <AddCardioLogScreen sessionId={id} />
      </AppDataProvider>,
    );
    await press("Rower");
    return id;
  };

  it("adds one Cardio Log for a double tap", async () => {
    const id = await openRower();
    await fireEvent.changeText(screen.getByLabelText("Duration (min) Rower"), "20");
    await press("Add Cardio Log");
    await press("Add Cardio Log");
    expect(api.getSession(id)!.cardioLogs).toHaveLength(1);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it("steps the distance by half a unit, and leaves it out below the first step", async () => {
    await openRower();
    const distance = () => screen.getByLabelText("Distance (km)");
    await press("Increase Distance (km)");
    await press("Increase Distance (km)");
    expect(distance()).toHaveDisplayValue("1");
    await fireEvent.changeText(distance(), "0.7");
    await press("Decrease Distance (km)");
    expect(distance()).toHaveDisplayValue("0.5");
    await press("Decrease Distance (km)");
    expect(distance()).toHaveDisplayValue("");
  });

  it("goes back to the choice with the phone's Back", async () => {
    const listen = jest.spyOn(BackHandler, "addEventListener");
    await openRower();
    const [, back] = listen.mock.lastCall!;
    expect(screen.queryByTestId("cardio-choice")).toBeNull();
    await act(async () => void expect(back(undefined as never)).toBe(true));
    expect(screen.getByTestId("cardio-choice")).toBeTruthy();
    listen.mockRestore();
  });
});

describe("putting cardio right", () => {
  /** A Session with 100 s of rowing, over 1.234 km, whose rounded texts would not read back as they were saved. */
  const openLogged = async () => {
    const cardio = (name: string) => ({ ...exercise(name, name, "machine", "back"), movementPattern: "cardio" as const });
    api = createAppDataApi(openTestDatabase(), [cardio("Rower"), cardio("Bike")]);
    api.setWeightUnit("kg");
    const { id } = api.startSession();
    const log = api.addCardioLog(id, { exerciseId: "Rower", durationSeconds: 100, distanceKm: km(1.234), intensity: "easy" });
    await render(
      <AppDataProvider api={api}>
        <AddCardioLogScreen sessionId={id} cardioLogId={log.id} />
      </AppDataProvider>,
    );
    return () => api.getSession(id)!.cardioLogs;
  };

  it("starts at what was logged, saves nothing unchanged, and leaves what was not touched exactly as it was", async () => {
    const logs = await openLogged();
    expect(screen.getByLabelText("Duration (min) Rower")).toHaveDisplayValue("1.67");
    expect(screen.getByLabelText("Distance (km)")).toHaveDisplayValue("1.23");
    expect(screen.getByRole("button", { name: "Save Cardio Log" })).toBeDisabled();
    await fireEvent.press(screen.getByLabelText("Vigorous"));
    await press("Save Cardio Log");
    expect(logs()).toMatchObject([{ exerciseId: "Rower", durationSeconds: 100, distanceKm: 1.234, intensity: "vigorous" }]);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it("changes which cardio it was and keeps the numbers", async () => {
    const logs = await openLogged();
    await press("Change cardio");
    await press("Bike");
    await fireEvent.changeText(screen.getByLabelText("Distance (km)"), "");
    await press("Save Cardio Log");
    expect(logs()).toMatchObject([{ exerciseId: "Bike", durationSeconds: 100, distanceKm: null, intensity: "easy" }]);
  });

  it("goes back from the choice to the numbers with the phone's Back", async () => {
    const listen = jest.spyOn(BackHandler, "addEventListener");
    await openLogged();
    await press("Change cardio");
    const [, back] = listen.mock.lastCall!;
    await act(async () => void expect(back(undefined as never)).toBe(true));
    expect(screen.queryByTestId("cardio-choice")).toBeNull();
    expect(screen.getByLabelText("Duration (min) Rower")).toBeTruthy();
    listen.mockRestore();
  });

  it("says when the Cardio Log is gone", async () => {
    api = createAppDataApi(openTestDatabase(), []);
    const { id } = api.startSession();
    await render(
      <AppDataProvider api={api}>
        <AddCardioLogScreen sessionId={id} cardioLogId="gone" />
      </AppDataProvider>,
    );
    expect(screen.getByText("Cardio Log not found.")).toBeTruthy();
  });
});

describe("the Exercise search", () => {
  it("lists the best match first and marks what was typed", async () => {
    await inSession();
    await search("curl barb");
    expect(picks()).toEqual(["Barbell Curl"]);
    const row = within(screen.getByTestId("picker-exercise"));
    expect(row.getByText("Barb").props.className).toBe("text-text");
    expect(row.getByText("Curl").props.className).toBe("text-text");
    expect(headings()).toEqual([]);
    expect(textProblems()).toEqual([]);
  });

  it("is emptied by its ✕, which is there only once something is typed", async () => {
    await inSession();
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    await search("squat");
    await press("Clear search");
    expect(screen.getByLabelText("Search exercises")).toHaveDisplayValue("");
    expect(picks()).toHaveLength(5);
  });

  it("stays above the results over the keyboard, where the muscles make room", async () => {
    await inSession();
    await openKeyboard();
    expect(within(screen.getByTestId("screen-body")).queryByLabelText("Search exercises")).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Muscle biceps" })).toBeTruthy();
    await search("curl");
    expect(screen.getByLabelText("Search exercises")).toHaveDisplayValue("curl");
    expect(screen.queryByRole("checkbox", { name: "Muscle biceps" })).toBeNull();
  });

  it("shows new results from their first", async () => {
    const scroll = jest.spyOn(FlatList.prototype, "scrollToOffset").mockImplementation(() => {});
    await inSession();
    expect(scroll).not.toHaveBeenCalled();
    await search("curl");
    expect(scroll).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    scroll.mockRestore();
  });

  it("says when the Gym Profile lacks what the match needs, and shows it on request", async () => {
    api.createGymProfile({ ...presetSettings("home-dumbbells"), name: "Home" });
    await inSession();
    await search("squat");
    expect(screen.getByText("Nothing for Home")).toBeTruthy();
    expect(screen.getByText("1 Exercise needs other Equipment.")).toBeTruthy();
    expect(textProblems()).toEqual([]);
    await press("Show it");
    expect(picks()).toEqual(["Barbell Squat"]);
    expect(screen.getByRole("button", { name: "Filters, 1 on" })).toHaveTextContent(/1$/);
  });

  it("offers to clear filters that leave nothing", async () => {
    await inSession();
    await fireEvent.press(screen.getByRole("checkbox", { name: "Muscle quadriceps" }));
    await search("curl");
    expect(screen.getByText("No Exercises match")).toBeTruthy();
    await press("Clear filters");
    expect(picks()).toHaveLength(3);
    await search("zzzz");
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });
});

describe("adding from the picker", () => {
  it("adds one with a single press", async () => {
    const added = await inSession();
    await press("Add Barbell Squat");
    expect(added()).toEqual(["Barbell_Squat"]);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it("gathers several with ＋ and adds them in that order, once", async () => {
    const added = await inSession("Cable_Twist");
    expect(screen.queryByTestId("screen-footer")).toBeNull();
    await press("Select Zottman Curl");
    await press("Select Barbell Squat");
    // Then a press on a row gathers too, so that a slip leaves nothing behind.
    await press("Add Barbell Curl");
    await press("Take back Barbell Squat");
    await search("squat");
    await press("Select Barbell Squat");
    await press("Deselect Barbell Squat");
    expect(mockRouter.back).not.toHaveBeenCalled();
    await press("Add 2 Exercises");
    expect(added()).toEqual(["Cable_Twist", "Zottman_Curl", "Barbell_Curl"]);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it("shows an Exercise from its photo and adds nothing", async () => {
    const added = await inSession();
    await press("Show Barbell Squat");
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/exercises/[id]", params: { id: "Barbell_Squat" } });
    expect(added()).toEqual([]);
  });

  it("adds several Exercise Slots to a Workout Template", async () => {
    const template = api.addWorkoutTemplate(api.createProgram({ name: "Arms", goalProfile: "Strength" }).id, "Arms A");
    api.addExerciseSlot(template.id, "Barbell_Curl");
    mockRoute.id = template.id;
    await show(<AddExerciseRoute />);
    expect(screen.getByRole("button", { name: "Add Barbell Curl" })).toHaveTextContent(/Already added/);
    await press("Select Zottman Curl");
    await press("Select Barbell Squat");
    await press("Add 2 Exercises");
    expect(api.listExerciseSlots(template.id).map((slot) => slot.exerciseId)).toEqual(["Barbell_Curl", "Zottman_Curl", "Barbell_Squat"]);
  });
});

describe("the other places an Exercise is looked for", () => {
  it("the library begins with what was done, as the picker does", async () => {
    did(["Zottman_Curl", 12.5, 10]);
    await show(<ExerciseLibraryScreen />);
    expect(headings()).toEqual(["Recent", "Common", "All others"]);
    expect(screen.getAllByTestId("exercise-row")[0]).toHaveTextContent(/Zottman Curl.*12\.5 kg × 10 reps/);
  });

  it("the import's search lists all there is, Excluded and unsupported too, without filters for them", async () => {
    api.createGymProfile(presetSettings("home-dumbbells"));
    api.excludeExercise("Barbell_Curl");
    const onPick = jest.fn();
    const onCancel = jest.fn();
    await show(<ExerciseSearch title="Exercise for BB Curls" onPick={onPick} onCancel={onCancel} />);
    expect(screen.getAllByTestId("search-result")).toHaveLength(5);
    expect(screen.queryByRole("button", { name: /^Filters/ })).toBeNull();
    expect(screen.getByLabelText("Search exercises").props.autoFocus).toBe(true);
    await search("bb curl");
    expect(screen.getByTestId("search-result")).toHaveTextContent(/Biceps · barbell · excluded/);
    expect(textProblems()).toEqual([]);
    await press("Barbell Curl");
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: "Barbell_Curl" }));
    await press("Cancel");
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
