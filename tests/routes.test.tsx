import { render, screen } from "@testing-library/react-native";
import ExerciseDetailRoute from "../app/exercises/[id]";
import ExerciseLibraryRoute from "../app/exercises/index";
import RootLayout from "../app/_layout";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";

jest.setTimeout(60000);

const mockMigrations = { current: { success: true, error: undefined as Error | undefined } };

jest.mock("../global.css", () => ({}), { virtual: true });
jest.mock("expo-router", () => {
  const { Text: T, Pressable } = jest.requireActual("react-native");
  return {
    Link: ({ children }: { children: unknown }) => <Pressable>{children as never}</Pressable>,
    Stack: () => <T>Stack</T>,
    useLocalSearchParams: () => ({ id: "squat" }),
    useFocusEffect: () => undefined,
  };
});
jest.mock("drizzle-orm/expo-sqlite/migrator", () => ({ useMigrations: () => mockMigrations.current }));
jest.mock("../src/data/client", () => ({ openAppDatabase: () => jest.requireActual("../src/data/testing").openTestDatabase() }));
jest.mock("../src/components/ExerciseDetailScreen", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { ExerciseDetailScreen: ({ exerciseId }: { exerciseId: string }) => <T>detail {exerciseId}</T> };
});

describe("routes", () => {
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
