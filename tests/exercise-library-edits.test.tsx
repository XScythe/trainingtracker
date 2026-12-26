import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import EditExerciseRoute from "../app/(tabs)/(train)/exercises/edit/[id]";
import NewCustomExerciseRoute from "../app/(tabs)/(train)/exercises/new";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ExerciseDetailScreen } from "../src/components/ExerciseDetailScreen";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
import { textProblems } from "./support/rendered-text";

const mockRouter = { back: jest.fn(), replace: jest.fn(), push: jest.fn() };
const mockRoute = { id: "squat" };
/** Comes back to the screen, as from one that was opened over it. */
let mockFocus = () => {};
const mockPickPhoto = jest.fn<Promise<string | null>, []>();

jest.mock("expo-router", () => {
  const { Pressable } = jest.requireActual("react-native");
  return {
    Link: ({ children }: { children: React.ReactElement }) => <Pressable>{children}</Pressable>,
    useFocusEffect: (onFocus: () => void) => {
      mockFocus = onFocus;
      jest.requireActual("react").useEffect(onFocus, [onFocus]);
    },
    useLocalSearchParams: () => mockRoute,
    useRouter: () => mockRouter,
    // The system hides its header: the app's own draws what stands at its end.
    Stack: {
      Screen: ({ options }: { options: { headerRight?: (props: object) => React.ReactNode } }) => options.headerRight?.({}) ?? null,
    },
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
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
/** Opens the filters from the button beside the search field, does what is asked there and closes them. */
const filter = async (choose: () => Promise<unknown>) => {
  await fireEvent.press(screen.getByRole("button", { name: /^Filters/ }));
  await choose();
  await fireEvent.press(screen.getByRole("button", { name: /^Show \d+ Exercises?$/ }));
};
const showExcluded = () => filter(async () => fireEvent.press(screen.getByRole("switch", { name: "Show Excluded Exercises" })));
const rows = () => screen.queryAllByTestId("exercise-row").length;
/** Opens a field of the Exercise editor and chooses among its values; one of several closes it, any of them is done with Done. */
const choose = async (field: string, ...values: string[]) => {
  await fireEvent.press(screen.getByRole("button", { name: new RegExp(`^${field}: `) }));
  for (const value of values) await fireEvent.press(screen.getByLabelText(`${field} ${value}`));
  const done = screen.queryByRole("button", { name: "Done" });
  if (done) await fireEvent.press(done);
};

describe("Excluded Exercises on screen", () => {
  it("are excluded from the detail screen and no longer offered as Alternatives", async () => {
    await wrap(<ExerciseDetailScreen exerciseId="hack" />);
    await fireEvent.press(screen.getByRole("button", { name: "More options Hack Squat" }));
    await fireEvent.press(screen.getByRole("button", { name: "Exclude Hack Squat" }));
    expect(screen.getByLabelText("Excluded: never offered as an Alternative")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "More options Hack Squat" }));
    expect(screen.getByRole("button", { name: "Restore Hack Squat" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Reset to original/ })).toBeNull();

    await screen.unmount();
    await wrap(<ExerciseDetailScreen exerciseId="squat" />);
    expect(screen.queryByLabelText("Alternative Hack Squat")).toBeNull();
    expect(screen.getAllByLabelText("Alternative Goblet Squat").length).toBeGreaterThan(0);
  });

  it("are listed by the excluded filter in the library and restored from it", async () => {
    api.excludeExercise("hack");
    await wrap(<ExerciseLibraryScreen />);
    expect(screen.queryByText("Hack Squat")).toBeNull();

    await showExcluded();
    expect(screen.getByText("Hack Squat")).toBeTruthy();
    expect(screen.queryByText("Barbell Squat")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Restore Hack Squat" }));
    expect(screen.queryByText("Hack Squat")).toBeNull();

    await showExcluded();
    expect(screen.getByText("Hack Squat")).toBeTruthy();
    expect(api.getExercise("hack")?.excluded).toBe(false);
  });

  it("are listed for restore even when the active Gym Profile lacks their Equipment", async () => {
    api.createGymProfile(presetSettings("home-dumbbells"));
    const landmine = api.createCustomExercise({
      name: "Landmine Squat",
      movementPattern: "squat",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: [],
      equipment: "landmine",
      requiredEquipment: ["landmine"],
      loadType: "external",
      unilateral: false,
      notes: "",
      photoUri: null,
    });
    api.excludeExercise("hack");
    api.excludeExercise(landmine.id);
    await wrap(<ExerciseLibraryScreen />);
    expect(screen.queryByText("Hack Squat")).toBeNull();

    await showExcluded();
    expect(screen.getByRole("button", { name: "Filters, 1 on" })).toBeTruthy();
    expect(rows()).toBe(2);
    await fireEvent.press(screen.getByRole("button", { name: "Restore Hack Squat" }));
    await fireEvent.press(screen.getByRole("button", { name: "Restore Landmine Squat" }));
    expect(screen.getByText("No Excluded Exercises")).toBeTruthy();
    expect(api.listExercises({ excluded: true })).toEqual([]);
  });
});

describe("library filters on screen", () => {
  const comeBack = () => act(() => mockFocus());
  const byEquipment = (name: string) => filter(async () => fireEvent.press(screen.getByLabelText(`Equipment ${name}`)));
  const custom = (equipment: string, primaryMuscles: string[]) =>
    api.createCustomExercise({
      name: "Band Row",
      movementPattern: "horizontal pull",
      primaryMuscles,
      secondaryMuscles: [],
      equipment,
      requiredEquipment: [equipment],
      loadType: "external",
      unilateral: false,
      notes: "",
      photoUri: null,
    });

  it("stop filtering by an Equipment value no Exercise lists any more", async () => {
    const created = custom("pull-up bar", ["quadriceps"]);
    await wrap(<ExerciseLibraryScreen />);
    await byEquipment("pull-up bar");
    expect(rows()).toBe(1);

    api.updateExercise(created.id, { ...api.getExercise(created.id)!, equipment: "bands", requiredEquipment: ["bands"] });
    await comeBack();
    expect(screen.getByRole("button", { name: "Filters" })).toBeTruthy();
    expect(rows()).toBe(4);
  });

  it("stop filtering by a muscle no Exercise works any more", async () => {
    const created = custom("bands", ["lats"]);
    await wrap(<ExerciseLibraryScreen />);
    await fireEvent.press(screen.getByLabelText("Muscle lats"));
    expect(rows()).toBe(1);

    api.updateExercise(created.id, { ...api.getExercise(created.id)!, primaryMuscles: ["quadriceps"] });
    await comeBack();
    expect(screen.queryByLabelText("Muscle lats")).toBeNull();
    expect(rows()).toBe(4);
  });

  it("stay cleared when the value comes back", async () => {
    const created = custom("pull-up bar", ["quadriceps"]);
    await wrap(<ExerciseLibraryScreen />);
    await byEquipment("pull-up bar");
    api.updateExercise(created.id, { ...api.getExercise(created.id)!, equipment: "bands", requiredEquipment: ["bands"] });
    await comeBack();
    api.updateExercise(created.id, { ...api.getExercise(created.id)!, equipment: "pull-up bar", requiredEquipment: ["pull-up bar"] });
    await comeBack();
    expect(rows()).toBe(4);
    await press("Filters");
    expect(screen.getByRole("checkbox", { name: "Equipment pull-up bar" })).not.toBeChecked();
  });
});

describe("Custom Exercises on screen", () => {
  it("are created with name, Movement Pattern, muscles, Equipment, Load Type, notes and photo", async () => {
    mockPickPhoto.mockResolvedValue("file:///documents/exercise-photos/sled.jpg");
    await wrap(<NewCustomExerciseRoute />);
    await fireEvent.changeText(screen.getByLabelText("Name"), "Sled Push");
    await choose("Movement pattern", "carry");
    await choose("Primary muscles", "quadriceps");
    await choose("Equipment", "pull-up bar");
    await choose("Load type", "Distance");
    expect(screen.getByRole("button", { name: "Equipment: Pull-up bar" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("switch", { name: "Unilateral" }));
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
      requiredEquipment: ["pull-up bar"],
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
      requiredEquipment: ["machine"],
      loadType: "external",
      unilateral: false,
      notes: "Pin 4",
      photoUri: "file:///belt.jpg",
    });
    await wrap(<ExerciseLibraryScreen />);
    expect(screen.getByText("Quadriceps · machine · custom")).toBeTruthy();
    await screen.unmount();

    await wrap(<ExerciseDetailScreen exerciseId="squat" />);
    expect(screen.getAllByLabelText("Alternative Belt Squat").length).toBeGreaterThan(0);
    await screen.unmount();

    await wrap(<ExerciseDetailScreen exerciseId={created.id} />);
    expect(screen.getByLabelText("Custom Exercise")).toBeTruthy();
    expect(screen.getByText("Pin 4")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Edit Belt Squat" }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/exercises/edit/[id]", params: { id: created.id } });
    await fireEvent.press(screen.getByRole("button", { name: "More options Belt Squat" }));
    expect(screen.queryByRole("button", { name: /^Reset to original/ })).toBeNull();
    await screen.unmount();

    mockRoute.id = created.id;
    await wrap(<EditExerciseRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Remove photo" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(api.getExercise(created.id)?.photoUri).toBeNull();
    expect(mockRouter.back).toHaveBeenCalled();
  });
});

describe("deleting a Custom Exercise", () => {
  const own = () =>
    api.createCustomExercise({
      name: "Belt Squat",
      movementPattern: "squat",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: [],
      equipment: "machine",
      requiredEquipment: ["machine"],
      loadType: "external",
      unilateral: false,
      notes: "",
      photoUri: null,
    });
  const ask = async () => {
    await press("More options Belt Squat");
    await press("Delete Belt Squat");
  };

  it("says which Workout Templates it leaves, and leaves the screen once it is done", async () => {
    const { id } = own();
    const program = api.createProgram({ name: "P", goalProfile: "Hypertrophy" });
    api.addExerciseSlot(api.addWorkoutTemplate(program.id, "Legs").id, id);
    await wrap(<ExerciseDetailScreen exerciseId={id} />);
    await ask();
    expect(screen.getByText("It also leaves Legs. Past Sessions keep it. This cannot be undone.")).toBeTruthy();
    await press("Delete Belt Squat");
    expect(api.getExercise(id)?.deleted).toBe(true);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    // What is left is only read.
    expect(screen.queryByRole("button", { name: "Edit Belt Squat" })).toBeNull();
  });

  it("keeps it when asked to, and is not offered for a bundled one", async () => {
    const { id } = own();
    await wrap(<ExerciseDetailScreen exerciseId={id} />);
    await ask();
    expect(screen.getByText("Past Sessions keep it. This cannot be undone.")).toBeTruthy();
    await press("Keep Belt Squat");
    expect(api.getExercise(id)?.deleted).toBe(false);
    await screen.unmount();
    await wrap(<ExerciseDetailScreen exerciseId="squat" />);
    await press("More options Barbell Squat");
    expect(screen.queryByRole("button", { name: "Delete Barbell Squat" })).toBeNull();
  });
});

describe("the Exercise form on its own screens", () => {
  it.each<[string, () => React.ReactElement, string, string]>([
    ["a new Custom Exercise", () => <NewCustomExerciseRoute />, "squat", "Create Custom Exercise"],
    ["a bundled Exercise's edit", () => <EditExerciseRoute />, "squat", "Save"],
    ["a Custom Exercise's edit, with its photo", () => <EditExerciseRoute />, "custom", "Save"],
  ])("draws %s by the style guide, submitted from the footer", async (_, route, id, submit) => {
    const { id: customId } = api.createCustomExercise({
      name: "Belt Squat",
      movementPattern: "squat",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: [],
      equipment: "machine",
      requiredEquipment: ["machine"],
      loadType: "external",
      unilateral: false,
      notes: "Pin 4",
      photoUri: "file:///belt.jpg",
    });
    mockRoute.id = id === "custom" ? customId : id;
    await wrap(route());

    expect(within(screen.getByTestId("screen-footer")).getByRole("button", { name: submit })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(textProblems()).toEqual([]);
  });
});

describe("edits to a bundled Exercise on screen", () => {
  it("are saved as overrides and reset to the original from the detail screen", async () => {
    mockRoute.id = "squat";
    await wrap(<EditExerciseRoute />);
    expect(screen.queryByRole("button", { name: "Add photo" })).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Name"), "High-Bar Squat");
    await choose("Equipment", "machine");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(api.getExercise("squat")).toMatchObject({
      name: "High-Bar Squat",
      equipment: "machine",
      requiredEquipment: ["machine"],
      overridden: true,
    });
    await screen.unmount();

    await wrap(<ExerciseDetailScreen exerciseId="squat" />);
    expect(screen.getByLabelText("Bundled Exercise, edited by you")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "More options High-Bar Squat" }));
    await fireEvent.press(screen.getByRole("button", { name: "Reset to original High-Bar Squat" }));
    expect(screen.getByText("Barbell Squat")).toBeTruthy();
    expect(screen.queryByLabelText("Bundled Exercise, edited by you")).toBeNull();
    expect(api.getExercise("squat")?.overridden).toBe(false);
  });

  it("show the Equipment it needs, so an implicit pull-up bar can be cleared", async () => {
    api = createAppDataApi(openTestDatabase(), [
      {
        ...exercise("scapular", "Scapular Pull-Up", "body only", ["lats"]),
        equipment: null,
        equipmentCategories: ["bodyweight", "pull-up bar"],
      },
    ]);
    mockRoute.id = "scapular";
    await wrap(<EditExerciseRoute />);
    expect(screen.getByRole("button", { name: "Equipment: None" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Equipment needed: Pull-up bar" })).toBeTruthy();
    await choose("Equipment needed", "pull-up bar");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(api.getExercise("scapular")).toMatchObject({ equipment: null, requiredEquipment: [], overridden: true });
  });

  it("keep the bench when the listed bar is switched, and need any one of several selected bars", async () => {
    api = createAppDataApi(openTestDatabase(), [
      { ...exercise("incline", "Incline Curl", "barbell", ["biceps"]), equipmentCategories: ["barbell", "other"] },
      exercise("ez", "EZ Curl", "e-z curl bar", ["biceps"]),
    ]);
    mockRoute.id = "incline";
    await wrap(<EditExerciseRoute />);
    await choose("Equipment", "e-z curl bar");
    await press("Equipment needed: E-Z curl bar, other");
    expect(screen.getByLabelText("Equipment needed other")).toBeChecked();
    expect(screen.getByLabelText("Equipment needed barbell")).not.toBeChecked();
    await fireEvent.press(screen.getByLabelText("Equipment needed barbell"));
    await press("Done");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(api.getExercise("incline")).toMatchObject({
      equipment: "e-z curl bar",
      requiredEquipment: ["barbell", "e-z curl bar", "other"],
    });
  });

  it("keep what it needs when the listed Equipment is reselected, even a requirement cleared earlier", async () => {
    api = createAppDataApi(openTestDatabase(), [
      { ...exercise("assisted", "Band-Assisted Pull-Up", "other", ["lats"]), equipmentCategories: ["band", "pull-up bar"] },
      exercise("bands", "Band Pull-Apart", "bands", ["shoulders"]),
    ]);
    mockRoute.id = "assisted";
    await wrap(<EditExerciseRoute />);
    await choose("Equipment", "other");
    expect(screen.getByRole("button", { name: "Equipment needed: Bands, pull-up bar" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(api.getExercise("assisted")).toMatchObject({ equipment: "other", requiredEquipment: ["bands", "pull-up bar"] });
    await screen.unmount();

    api.updateExercise("assisted", { ...api.getExercise("assisted")!, requiredEquipment: [] });
    await wrap(<EditExerciseRoute />);
    await choose("Equipment", "other");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(api.getExercise("assisted")).toMatchObject({ equipment: "other", requiredEquipment: [] });
  });

  it("keep requirements the library no longer offers visible and removable", async () => {
    const created = api.createCustomExercise({
      name: "Sled Drag",
      movementPattern: "carry",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: [],
      equipment: null,
      requiredEquipment: ["sled"],
      loadType: "distance",
      unilateral: false,
      notes: "",
      photoUri: null,
    });
    mockRoute.id = created.id;
    await wrap(<EditExerciseRoute />);
    await choose("Equipment needed", "sled");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(api.getExercise(created.id)?.requiredEquipment).toEqual([]);
  });

  it("reports an unknown Exercise", async () => {
    mockRoute.id = "nope";
    await wrap(<EditExerciseRoute />);
    expect(screen.getByText("Exercise not found.")).toBeTruthy();
  });
});
