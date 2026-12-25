import { fireEvent, screen } from "@testing-library/react-native";
import { Stack } from "expo-router";
import { act, fireEvent as fireRouterEvent, renderRouter, testRouter } from "expo-router/testing-library";
import HomeRoute from "../app/(tabs)/(train)/index";
import ProgramRoute from "../app/(tabs)/(train)/programs/[id]";
import StarterProgramRoute from "../app/(tabs)/(train)/programs/starter";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { GymProfileGate } from "../src/components/GymProfileGate";
import { createAppDataApi, type AppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings, type GymProfilePresetId } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";

jest.setTimeout(60000);
// Home cancels a discarded Session's rest alert; loading the real module warns about Expo Go.

const press = async (name: string | RegExp) => fireRouterEvent.press(screen.getByRole("button", { name }));
/** Picks a number of training days from the bottom sheet its row opens. */
async function chooseDays(days: number) {
  await press(/^Training days per week: /);
  await fireEvent.press(screen.getByRole("radio", { name: `${days} days per week` }));
}

/** An install that has answered the onboarding steps before the Gym Profile. */
function beforeGymProfile(): AppDataApi {
  const api = createAppDataApi(openTestDatabase());
  api.setWeightUnit("kg");
  api.setGoalProfile("Hypertrophy");
  api.setTrainingExperience("beginner");
  return api;
}

/** Opens the app over this database, as a first launch or a relaunch does. */
async function launch(api: AppDataApi) {
  const Layout = () => (
    <AppDataProvider api={api}>
      <GymProfileGate>
        <Stack />
      </GymProfileGate>
    </AppDataProvider>
  );
  await renderRouter({ _layout: Layout, index: HomeRoute, "programs/[id]": ProgramRoute, "programs/starter": StarterProgramRoute });
}

/** Closes the app and opens it again over the same database. */
async function relaunch(api: AppDataApi) {
  await screen.unmount();
  await launch(api);
}

async function saveGymProfile(preset: GymProfilePresetId = "commercial") {
  await press({ commercial: "Commercial gym", "home-dumbbells": "Home dumbbells", bodyweight: "Bodyweight only", blank: "Blank" }[preset]);
  await press("Save and continue");
}

/** A first launch up to the Starter Program step: Gym Profile from a preset, no first Weigh-in. */
async function onboardTo(preset: GymProfilePresetId = "commercial"): Promise<AppDataApi> {
  const api = beforeGymProfile();
  await launch(api);
  await saveGymProfile(preset);
  await press("Skip");
  return api;
}

const header = (name: string) => screen.queryByRole("header", { name });
const HOME = "Take a ready-made Program, or build your own.";

describe("the Starter Program that ends onboarding", () => {
  it("previews each Workout Template for three training days, until another number is chosen", async () => {
    await onboardTo();

    expect(screen.getByRole("header", { name: "Starter Program" })).toBeTruthy();
    expect(screen.getByText("For Hypertrophy, beginner")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Training days per week: 3" })).toBeTruthy();
    // The four choices are in a bottom sheet, not on the step.
    expect(screen.queryAllByRole("radio")).toEqual([]);
    for (const name of ["Full Body A", "Full Body B", "Full Body C"]) expect(screen.getByRole("header", { name })).toBeTruthy();
    expect(screen.getAllByText("Barbell Squat")[0]).toBeTruthy();
    expect(screen.getAllByText("3 × 6–15 reps · rest 2m 15s")[0]).toBeTruthy();
    expect(screen.queryByText(/No Exercise for/)).toBeNull();
    expect(textProblems()).toEqual([]);

    await chooseDays(4);

    expect(screen.queryAllByRole("radio")).toEqual([]);
    expect(screen.getByRole("button", { name: "Training days per week: 4" })).toBeTruthy();
    for (const name of ["Upper A", "Lower A", "Upper B", "Lower B"]) expect(screen.getByRole("header", { name })).toBeTruthy();
    expect(screen.queryByRole("header", { name: "Full Body A" })).toBeNull();
  });

  it("becomes the active Program on Accept, with its first Workout Template as Next Up on Home", async () => {
    const api = await onboardTo();
    await chooseDays(4);

    await press("Accept");

    expect(api.getActiveProgram()?.name).toBe("Starter Program");
    expect(screen.getByTestId("next-up")).toHaveTextContent("Upper A");
  });

  it("opens in the Program Builder on Edit, saved, with Home behind it", async () => {
    const api = await onboardTo();

    await press("Edit");

    expect(api.getActiveProgram()?.name).toBe("Starter Program");
    expect(screen.getByRole("header", { name: "Workout Templates" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Full Body A" })).toBeTruthy();

    await act(async () => testRouter.back());
    expect(screen.getByTestId("next-up")).toHaveTextContent("Full Body A");
  });

  it("is not saved on Skip", async () => {
    const api = await onboardTo();

    await press("Skip");

    expect(api.listPrograms()).toEqual([]);
    expect(screen.getByText(HOME)).toBeTruthy();
  });

  it("offers the four numbers of training days in a sheet that closes without a choice", async () => {
    await onboardTo();

    await press("Training days per week: 3");

    expect(screen.getByRole("header", { name: "Training days per week" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "3 days per week", checked: true })).toBeTruthy();
    expect(screen.getAllByRole("radio").map((r) => r.props.accessibilityLabel)).toEqual([
      "2 days per week",
      "3 days per week",
      "4 days per week",
      "5 days per week",
    ]);
    expect(textProblems()).toEqual([]);

    await press("Close");

    expect(screen.queryAllByRole("radio")).toEqual([]);
    expect(header("Full Body C")).toBeTruthy();
  });

  it("closes the sheet on Android back, keeping the choice", async () => {
    await onboardTo();
    await press("Training days per week: 3");

    await act(async () => screen.getByTestId("bottom-sheet").props.onRequestClose());

    expect(screen.queryAllByRole("radio")).toEqual([]);
    expect(screen.getByRole("button", { name: "Training days per week: 3" })).toBeTruthy();
  });

  it("names the muscles the Gym Profile has no Exercise for", async () => {
    await onboardTo("bodyweight");

    expect(
      screen.getByText("No Exercise for back, hamstrings, shoulders, biceps or calves with this Gym Profile. Choose Edit to add your own."),
    ).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });
});

describe("the Starter Program from Train, for who skipped it", () => {
  const skipped = async () => {
    const api = await onboardTo();
    await press("Skip");
    await press("See a Starter Program");
    return api;
  };

  it("has nothing to skip, and is Next Up on Accept", async () => {
    const api = await skipped();
    expect(screen).toHavePathname("/programs/starter");
    expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
    expect(textProblems()).toEqual([]);
    await press("Accept");
    expect(screen).toHavePathname("/");
    expect(api.getActiveProgram()?.name).toBe("Starter Program");
    expect(screen.getByTestId("next-up")).toHaveTextContent("Full Body A");
  });

  it("opens in the Program Builder on Edit, with Train behind it", async () => {
    await skipped();
    await press("Edit");
    expect(screen.getByRole("header", { name: "Workout Templates" })).toBeTruthy();
    await act(async () => testRouter.back());
    expect(screen).toHavePathname("/");
  });

  it("saves nothing on Back", async () => {
    const api = await skipped();
    await act(async () => testRouter.back());
    expect(api.listPrograms()).toEqual([]);
  });
});

describe("closing the app during onboarding", () => {
  it("comes back to the choice of a preset before the Gym Profile is saved", async () => {
    const api = beforeGymProfile();
    await launch(api);
    await press("Commercial gym");

    await relaunch(api);

    expect(screen.getByText("Set up your first Gym Profile")).toBeTruthy();
  });

  it("comes back to the first Weigh-in after the Gym Profile is saved", async () => {
    const api = beforeGymProfile();
    await launch(api);
    await saveGymProfile();

    await relaunch(api);
    await relaunch(api);

    expect(header("Your first Weigh-in")).toBeTruthy();
    expect(api.listGymProfiles()).toHaveLength(1);
  });

  it("comes back to the Starter Program after the first Weigh-in is skipped", async () => {
    const api = await onboardTo();

    await relaunch(api);
    await relaunch(api);

    expect(header("Starter Program")).toBeTruthy();
  });

  it("comes back to the Starter Program after the first Weigh-in is saved", async () => {
    const api = beforeGymProfile();
    await launch(api);
    await saveGymProfile();
    await fireEvent.changeText(screen.getByLabelText("Weight (kg)"), "80");
    await press("Save Weigh-in");

    await relaunch(api);

    expect(header("Starter Program")).toBeTruthy();
    expect(api.listWeighIns()).toHaveLength(1);
  });

  it("does not ask for a second first Weigh-in when it closed before moving on from a saved one", async () => {
    const api = beforeGymProfile();
    await launch(api);
    await saveGymProfile();
    api.addWeighIn({ weightKg: kg(80), recordedAt: 1_772_000_000_000 });

    await relaunch(api);

    expect(header("Starter Program")).toBeTruthy();
  });

  it("comes back to the Starter Program after other training days were chosen", async () => {
    const api = await onboardTo();
    await chooseDays(5);

    await relaunch(api);

    expect(header("Starter Program")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Training days per week: 3" })).toBeTruthy();
    expect(api.listPrograms()).toEqual([]);
  });

  it.each([
    ["Accept", /Full Body A/],
    ["Edit", /Full Body A/],
    ["Skip", /Nothing planned yet/],
  ])("goes to Home once the Starter Program was answered with %s", async (answer, home) => {
    const api = await onboardTo();
    await press(answer);

    await relaunch(api);

    expect(header("Starter Program")).toBeNull();
    expect(screen.queryByText("Set up your first Gym Profile")).toBeNull();
    expect(screen.getByText(home)).toBeTruthy();
  });

  it("keeps an install that has a Gym Profile from before out of onboarding", async () => {
    const api = beforeGymProfile();
    api.createGymProfile(presetSettings("commercial"));

    await launch(api);

    expect(screen.getByText(HOME)).toBeTruthy();
  });
});
