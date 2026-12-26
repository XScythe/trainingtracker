import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { GymProfileEditor } from "../src/components/GymProfileEditor";
import { GymProfileGate } from "../src/components/GymProfileGate";
import { createAppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { achievableLoads, presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";

jest.mock("expo-router", () => {
  const { Pressable } = jest.requireActual("react-native");
  return { Link: ({ children }: { children: unknown }) => <Pressable>{children as never}</Pressable>, useFocusEffect: () => undefined };
});
jest.setTimeout(60000);

const ex = (id: string, name: string, equipment: string | null): BundledExercise => ({
  id,
  name,
  equipment,
  level: null,
  category: "strength",
  primaryMuscles: ["x"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "isolation" as const,
  equipmentCategories: [] as never[],
  loadType: "external" as const,
  unilateral: false,
  cues: [] as string[],
});
const exercises = [ex("curl", "Dumbbell Curl", "dumbbell"), ex("squat", "Barbell Squat", "barbell")];

describe("GymProfileGate", () => {
  it("creates the first Gym Profile from a preset during onboarding", async () => {
    const api = createAppDataApi(openTestDatabase(), exercises);
    // Chosen at the step before; the Starter Program is built from them.
    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("beginner");
    await render(
      <AppDataProvider api={api}>
        <GymProfileGate>
          <Text>Home</Text>
        </GymProfileGate>
      </AppDataProvider>,
    );
    expect(screen.getByText("Set up your first Gym Profile")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Home dumbbells" }));
    expect(screen.getByRole("checkbox", { name: "dumbbell", checked: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Save and continue" }));
    // The optional first Weigh-in comes next (tests/body-weight.test.tsx), then the Starter Program (tests/starter-program.test.tsx).
    await fireEvent.press(screen.getByRole("button", { name: "Skip" }));
    await fireEvent.press(screen.getByRole("button", { name: "Skip" }));
    expect(screen.getByText("Home")).toBeTruthy();
    expect(api.getActiveGymProfile()?.name).toBe("Home dumbbells");
  });

  it("is skipped once a Gym Profile exists", async () => {
    const api = createAppDataApi(openTestDatabase(), exercises);
    api.createGymProfile(presetSettings("blank"));
    await render(
      <AppDataProvider api={api}>
        <GymProfileGate>
          <Text>Home</Text>
        </GymProfileGate>
      </AppDataProvider>,
    );
    expect(screen.getByText("Home")).toBeTruthy();
  });
});

describe("saving an unchanged Gym Profile in lb", () => {
  it("keeps stored loads that do not survive a kg to lb round trip", async () => {
    const api = createAppDataApi(openTestDatabase(), exercises);
    api.setWeightUnit("lb");
    const profile = api.createGymProfile({
      ...presetSettings("home-dumbbells"),
      machineStackStepKg: kg(5 / 2.2046226218),
      machineStackMaxKg: kg(50 / 2.2046226218),
    });
    const saved: unknown[] = [];
    await render(
      <AppDataProvider api={api}>
        <GymProfileEditor initial={profile} submitLabel="Save" onSubmit={(settings) => saved.push(settings)} />
      </AppDataProvider>,
    );
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(saved[0]).toMatchObject({
      dumbbellMaxKg: 24,
      machineStackStepKg: profile.machineStackStepKg,
      machineStackMaxKg: profile.machineStackMaxKg,
    });
  });

  it("keeps every step up to a typed lb maximum", async () => {
    const api = createAppDataApi(openTestDatabase(), exercises);
    api.setWeightUnit("lb");
    const profile = api.createGymProfile({ ...presetSettings("blank"), equipment: ["machine"], machineStackStepKg: kg(5 / 2.2046226218) });
    const saved: unknown[] = [];
    await render(
      <AppDataProvider api={api}>
        <GymProfileEditor initial={profile} submitLabel="Save" onSubmit={(settings) => saved.push(settings)} />
      </AppDataProvider>,
    );
    await fireEvent.changeText(screen.getByLabelText("Machine stack maximum (lb)"), "50");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(achievableLoads(saved[0] as never).machine).toHaveLength(10);
  });
});

describe("the loads of a Gym Profile", () => {
  it("are asked only for Equipment the gym has, and kept while it is off", async () => {
    const api = createAppDataApi(openTestDatabase(), exercises);
    const profile = api.createGymProfile(presetSettings("home-dumbbells"));
    const saved: { dumbbellMaxKg: number | null }[] = [];
    await render(
      <AppDataProvider api={api}>
        <GymProfileEditor initial={profile} submitLabel="Save" onSubmit={(settings) => saved.push(settings)} />
      </AppDataProvider>,
    );
    expect(screen.getByRole("header", { name: "Dumbbells" })).toBeTruthy();
    expect(screen.queryByRole("header", { name: "Barbell" })).toBeNull();
    expect(screen.queryByRole("header", { name: "Weight stacks" })).toBeNull();
    await fireEvent.press(screen.getByRole("checkbox", { name: "barbell", checked: false }));
    expect(screen.getByRole("header", { name: "Barbell" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("checkbox", { name: "dumbbell", checked: true }));
    expect(screen.queryByRole("header", { name: "Dumbbells" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(saved[0].dumbbellMaxKg).toBe(profile.dumbbellMaxKg);
  });
});

describe("Gym Profile Equipment the library does not list", () => {
  it("stays visible and removable", async () => {
    const api = createAppDataApi(openTestDatabase(), exercises);
    const profile = api.createGymProfile(presetSettings("home-dumbbells"));
    const saved: { equipment: string[] }[] = [];
    await render(
      <AppDataProvider api={api}>
        <GymProfileEditor initial={profile} submitLabel="Save" onSubmit={(settings) => saved.push(settings)} />
      </AppDataProvider>,
    );
    await fireEvent.press(screen.getByRole("checkbox", { name: "body only", checked: true }));
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(saved[0].equipment).toEqual(["dumbbell"]);
  });
});

describe("library and the active Gym Profile", () => {
  it("shows only supported Exercises until the toggle shows all", async () => {
    const api = createAppDataApi(openTestDatabase(), exercises);
    api.createGymProfile(presetSettings("home-dumbbells"));
    await render(
      <AppDataProvider api={api}>
        <ExerciseLibraryScreen />
      </AppDataProvider>,
    );
    expect(screen.getByText("Dumbbell Curl")).toBeTruthy();
    expect(screen.queryByText("Barbell Squat")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Filters" }));
    await fireEvent.press(screen.getByText(/^Show all, not just/));
    expect(screen.getByText("Barbell Squat")).toBeTruthy();
  });
});
