import { fireEvent, render, screen } from "@testing-library/react-native";
import ExerciseDetailRoute from "../app/(tabs)/(train)/exercises/[id]";
import ExerciseLibraryRoute from "../app/(tabs)/(train)/exercises/index";
import RootLayout from "../app/_layout";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { GYM_PROFILE_PRESETS, presetSettings } from "../src/domain/gym-profile";
import { colors, fonts } from "../src/theme";
import { renderedText, textProblems } from "./support/rendered-text";

jest.setTimeout(60000);

const mockMigrations = { current: { success: true, error: undefined as Error | undefined } };
const mockFonts = { current: [true, null] as [boolean, Error | null], requested: [] as string[] };
const mockNavigation = {
  theme: undefined as { dark: boolean; colors: Record<string, string> } | undefined,
  screenOptions: undefined as { header?: () => unknown } | undefined,
};
const mockHideSplash = jest.fn(() => Promise.resolve());

jest.mock("expo-font", () => ({
  ...jest.requireActual("expo-font"),
  useFonts: (requested: Record<string, unknown>) => {
    mockFonts.requested = Object.keys(requested);
    return mockFonts.current;
  },
}));
jest.mock("expo-splash-screen", () => ({ preventAutoHideAsync: () => Promise.resolve(), hideAsync: () => mockHideSplash() }));

jest.mock("../global.css", () => ({}), { virtual: true });
jest.mock("expo-router", () => {
  const { Text: T, Pressable } = jest.requireActual("react-native");
  return {
    Link: ({ children }: { children: unknown }) => <Pressable>{children as never}</Pressable>,
    Stack: Object.assign(
      ({ screenOptions }: { screenOptions: typeof mockNavigation.screenOptions }) => {
        mockNavigation.screenOptions = screenOptions;
        return <T>Stack</T>;
      },
      { Screen: () => null },
    ),
    useLocalSearchParams: () => ({ id: "squat" }),
    useFocusEffect: () => undefined,
    DarkTheme: { dark: true, colors: {} },
    ThemeProvider: ({ value, children }: { value: typeof mockNavigation.theme; children: unknown }) => {
      mockNavigation.theme = value;
      return children;
    },
  };
});
jest.mock("drizzle-orm/expo-sqlite/migrator", () => ({ useMigrations: () => mockMigrations.current }));
const mockDatabase = { current: undefined as unknown };
jest.mock("../src/data/client", () => ({
  openAppDatabase: () => mockDatabase.current ?? jest.requireActual("../src/data/testing").openTestDatabase(),
}));
jest.mock("../src/components/ExerciseDetailScreen", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { ExerciseDetailScreen: ({ exerciseId }: { exerciseId: string }) => <T>detail {exerciseId}</T> };
});

describe("routes", () => {
  beforeEach(() => {
    mockMigrations.current = { success: true, error: undefined };
    mockFonts.current = [true, null];
    mockHideSplash.mockClear();
    mockDatabase.current = undefined;
  });

  it("root layout renders nothing, behind the splash screen, until the fonts load", async () => {
    mockFonts.current = [false, null];
    await render(<RootLayout />);
    expect(screen.queryByText("Which units do you use?")).toBeNull();
    expect(mockHideSplash).not.toHaveBeenCalled();
  });

  it("root layout loads the families the theme names, and the icons, then drops the splash screen", async () => {
    await render(<RootLayout />);
    expect(screen.getByText("Which units do you use?")).toBeTruthy();
    expect(mockFonts.requested).toEqual(expect.arrayContaining([...Object.values(fonts), "material-community"]));
    expect(mockHideSplash).toHaveBeenCalled();
  });

  it("root layout opens with system fonts when a font cannot load", async () => {
    mockFonts.current = [false, new Error("bad font")];
    await render(<RootLayout />);
    expect(screen.getByText("Which units do you use?")).toBeTruthy();
  });

  it("root layout gives navigation chrome the dark tokens", async () => {
    await render(<RootLayout />);
    expect(mockNavigation.theme).toMatchObject({ dark: true, colors: { background: colors.bg, card: colors.bg, text: colors.text } });
  });

  it("root layout leaves every header to the app's own frame", async () => {
    // Past the gates, which ask for the units, Goal Profile, Training Experience and a first Gym Profile.
    const ready = openTestDatabase();
    const api = createAppDataApi(ready, []);
    api.setWeightUnit("kg");
    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("beginner");
    api.createGymProfile(presetSettings(GYM_PROFILE_PRESETS[0].id));
    mockDatabase.current = ready;
    await render(<RootLayout />);
    expect(mockNavigation.screenOptions).toMatchObject({ headerTransparent: true });
    expect(mockNavigation.screenOptions?.header?.()).toBeNull();
  });

  it("root layout asks for the Goal Profile and Training Experience after the units, before the Gym Profile", async () => {
    await render(<RootLayout />);
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("What is your Goal Profile?")).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Strength" }));
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("What is your Training Experience?")).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Intermediate" }));
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Set up your first Gym Profile")).toBeTruthy();
  });

  it.each([
    ["once the fonts load", [true, null]],
    ["before the fonts load", [false, null]],
    ["when a font cannot load", [false, new Error("bad font")]],
  ] as const)("root layout writes a migration error in body type, %s", async (_, state) => {
    mockFonts.current = [...state];
    mockMigrations.current = { success: false, error: new Error("boom") };
    await render(<RootLayout />);
    expect(renderedText()).toHaveLength(1);
    expect(textProblems()).toEqual([]);
    expect(screen.getByText("Could not update the database: boom")).toBeTruthy();
  });

  it("exercises index route lists the exercises", async () => {
    const exercise = {
      id: "squat",
      name: "Barbell Squat",
      equipment: "barbell",
      level: null,
      category: "strength",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: [],
      instructions: [],
      movementPattern: "squat" as const,
      equipmentCategories: ["barbell" as const],
      loadType: "external" as const,
      unilateral: false,
      cues: [],
    };
    const api = createAppDataApi(openTestDatabase(), [exercise]);
    await render(
      <AppDataProvider api={api}>
        <ExerciseLibraryRoute />
      </AppDataProvider>,
    );
    expect(screen.getByText("Barbell Squat")).toBeTruthy();
  });

  it("exercise detail route passes the id param to the screen", async () => {
    await render(<ExerciseDetailRoute />);
    expect(screen.getByText("detail squat")).toBeTruthy();
  });

  it("root layout renders the units gate once migrations succeed", async () => {
    mockMigrations.current = { success: true, error: undefined };
    await render(<RootLayout />);
    expect(screen.getByText("Which units do you use?")).toBeTruthy();
  });

  it("root layout shows migration errors", async () => {
    mockMigrations.current = { success: false, error: new Error("boom") };
    await render(<RootLayout />);
    expect(screen.getByText("Could not update the database: boom")).toBeTruthy();
  });

  it("root layout renders nothing while migrating", async () => {
    mockMigrations.current = { success: false, error: undefined };
    await render(<RootLayout />);
    expect(screen.queryByText("Stack")).toBeNull();
    expect(screen.queryByText("Which units do you use?")).toBeNull();
  });
});
