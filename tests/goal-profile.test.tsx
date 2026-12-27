import { fireEvent, render, screen } from "@testing-library/react-native";
import { router, Stack } from "expo-router";
import { act, fireEvent as fireRouterEvent, renderRouter, testRouter } from "expo-router/testing-library";
import { Text } from "react-native";
import HomeRoute from "../app/(tabs)/(train)/index";
import NewProgramRoute from "../app/(tabs)/(train)/programs/new";
import SettingsRoute from "../app/(tabs)/(train)/settings";
import WorkoutTemplateRoute from "../app/(tabs)/(train)/workout-templates/[id]/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { GoalProfileGate } from "../src/components/GoalProfileGate";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { activeTargets } from "../src/domain/goal-profile-targets";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";

jest.setTimeout(60000);

const GOALS = ["Strength", "Hypertrophy", "Muscular Endurance", "Fat Loss", "General Fitness"];

const gate = (db: ReturnType<typeof openTestDatabase>) => (
  <AppDataProvider api={createAppDataApi(db, [])}>
    <GoalProfileGate>
      <Text>Next step</Text>
    </GoalProfileGate>
  </AppDataProvider>
);

const press = (role: "radio" | "button", name: string) => fireEvent.press(screen.getByRole(role, { name }));

describe("Goal Profile and Training Experience onboarding", () => {
  it("asks for one of the five Goal Profiles, none chosen for the user", async () => {
    await render(gate(openTestDatabase()));
    expect(screen.getByRole("header", { name: "What is your Goal Profile?" })).toBeTruthy();
    const radios = screen.getAllByRole("radio", { checked: false });
    expect(radios).toHaveLength(GOALS.length);
    for (const [i, goal] of GOALS.entries()) expect(radios[i]).toHaveAccessibleName(goal);
    expect(screen.getByRole("button", { name: "Continue", disabled: true })).toBeTruthy();
    expect(screen.queryByText("Next step")).toBeNull();
    expect(textProblems()).toEqual([]);
  });

  it("then asks for the Training Experience, and persists both choices", async () => {
    const db = openTestDatabase();
    await render(gate(db));
    await press("radio", "Fat Loss");
    await press("button", "Continue");
    expect(createAppDataApi(db).getGoalProfile()).toBe("Fat Loss");

    expect(screen.getByRole("header", { name: "What is your Training Experience?" })).toBeTruthy();
    expect(screen.getByText("Under about 1 year of consistent training")).toBeTruthy();
    expect(screen.getByText("About 1 to 3 years")).toBeTruthy();
    expect(screen.getByText("More than about 3 years")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue", disabled: true })).toBeTruthy();
    expect(textProblems()).toEqual([]);

    await press("radio", "Beginner");
    await press("button", "Continue");
    expect(screen.getByText("Next step")).toBeTruthy();
    expect(createAppDataApi(db).getActiveTargets()).toEqual(activeTargets("Fat Loss", "beginner"));
  });

  it("resumes at the Training Experience step when only the Goal Profile was chosen", async () => {
    const db = openTestDatabase();
    createAppDataApi(db).setGoalProfile("Strength");
    await render(gate(db));
    expect(screen.getByText("What is your Training Experience?")).toBeTruthy();
    expect(screen.queryByText("What is your Goal Profile?")).toBeNull();
  });

  it("is skipped on later launches", async () => {
    const db = openTestDatabase();
    createAppDataApi(db).setGoalProfile("Strength");
    createAppDataApi(db).setTrainingExperience("advanced");
    await render(gate(db));
    expect(screen.getByText("Next step")).toBeTruthy();
  });
});

const bench: BundledExercise = {
  id: "Bench_Press",
  name: "Bench Press",
  equipment: "dumbbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: ["Press."],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
};

/** Past onboarding in kg, as a beginner chasing Hypertrophy, with a 100 kg target load in a Workout Template. */
const setup = () => {
  const api = createAppDataApi(openTestDatabase(), [bench]);
  api.setWeightUnit("kg");
  api.setGoalProfile("Hypertrophy");
  api.setTrainingExperience("beginner");
  api.createGymProfile(presetSettings("home-dumbbells"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Strength" });
  const template = api.addWorkoutTemplate(program.id, "Upper A");
  const slot = api.addExerciseSlot(template.id, "Bench_Press");
  api.updateSetPrescription(slot.id, { ...slot, loadKg: kg(100) });
  return { api, template };
};

const openApp = async (api: AppDataApi, url: string) => {
  const Layout = () => (
    <AppDataProvider api={api}>
      <Stack />
    </AppDataProvider>
  );
  return renderRouter(
    {
      _layout: Layout,
      index: HomeRoute,
      settings: SettingsRoute,
      "programs/new": NewProgramRoute,
      "workout-templates/[id]/index": WorkoutTemplateRoute,
    },
    { initialUrl: url },
  );
};

const tap = (role: "radio" | "button", name: string) => fireRouterEvent.press(screen.getByRole(role, { name }));
const chosen = (name: string) => screen.getByRole("radio", { name, checked: true });
/** A setting's row, which says its value. */
const row = (name: string) => screen.getByRole("button", { name });

describe("settings", () => {
  it("shows the units, Goal Profile and Training Experience in use", async () => {
    const { api } = setup();
    await openApp(api, "/settings");
    expect(chosen("kg")).toBeTruthy();
    expect(row("Goal Profile: Hypertrophy")).toBeTruthy();
    expect(row("Training Experience: Beginner")).toBeTruthy();
    // The two units are all there is to choose from: the rest is behind its rows.
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(textProblems()).toEqual([]);
    await tap("button", "Goal Profile: Hypertrophy");
    expect(chosen("Hypertrophy")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });

  it("heads its three groups, and chooses the default rest in a sheet", async () => {
    const { api } = setup();
    await openApp(api, "/settings");
    for (const name of ["Training", "Rest between sets", "Data"]) {
      expect(screen.getByRole("header", { name })).toBeTruthy();
    }
    await fireRouterEvent.press(screen.getByRole("button", { name: /^Default rest: / }));
    await tap("radio", "1m 45s");
    expect(api.getDefaultRestSeconds()).toBe(105);
    expect(row("Default rest: 1m 45s")).toBeTruthy();
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
  });

  it("changes each of them at once, and the choice is still there on return", async () => {
    const { api } = setup();
    await openApp(api, "/");
    await act(async () => router.push("/settings"));
    await tap("radio", "lb");
    await tap("button", "Goal Profile: Hypertrophy");
    await tap("radio", "General Fitness");
    await tap("button", "Training Experience: Beginner");
    await tap("radio", "Advanced");
    expect(chosen("lb")).toBeTruthy();
    expect(row("Goal Profile: General Fitness")).toBeTruthy();
    expect(row("Training Experience: Advanced")).toBeTruthy();
    expect(api.getWeightUnit()).toBe("lb");
    expect(api.getActiveTargets()).toEqual(activeTargets("General Fitness", "advanced"));

    await act(async () => testRouter.back());
    await act(async () => router.push("/settings"));
    expect(chosen("lb")).toBeTruthy();
    expect(row("Goal Profile: General Fitness")).toBeTruthy();
    expect(row("Training Experience: Advanced")).toBeTruthy();
  });

  it("begins the week on Monday until Sunday is chosen", async () => {
    const { api } = setup();
    await openApp(api, "/settings");
    await fireEvent.press(screen.getByRole("button", { name: "Week starts: Monday" }));
    expect(chosen("Monday")).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Sunday" }));
    expect(screen.getByRole("button", { name: "Week starts: Sunday" })).toBeTruthy();
    expect(api.getFirstWeekday()).toBe(6);
  });

  it("shows the next screens in the new unit and offers a new Program the new Goal Profile", async () => {
    const { api, template } = setup();
    await openApp(api, "/");
    await act(async () => router.push("/settings"));
    await tap("radio", "lb");
    await tap("button", "Goal Profile: Hypertrophy");
    await tap("radio", "Muscular Endurance");
    await act(async () => testRouter.back());

    await act(async () => router.push({ pathname: "/workout-templates/[id]", params: { id: template.id } }));
    expect(screen.getByTestId("exercise-slot")).toHaveTextContent(/· 220\.5 lb$/);
    await act(async () => testRouter.back());

    await act(async () => router.push("/programs/new"));
    expect(screen.getByRole("button", { name: "Goal Profile: Muscular Endurance" })).toBeTruthy();
  });
});
