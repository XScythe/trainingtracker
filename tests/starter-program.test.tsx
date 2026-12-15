import { fireEvent, screen } from "@testing-library/react-native";
import { Stack } from "expo-router";
import { act, fireEvent as fireRouterEvent, renderRouter, testRouter } from "expo-router/testing-library";
import HomeRoute from "../app/index";
import ProgramRoute from "../app/programs/[id]";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { GymProfileGate } from "../src/components/GymProfileGate";
import { createAppDataApi, type AppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { GymProfilePresetId } from "../src/domain/gym-profile";
import { textProblems } from "./support/rendered-text";

jest.setTimeout(60000);
// Home cancels a discarded Session's rest alert; loading the real module warns about Expo Go.
jest.mock("../src/notifications/rest-notification", () => ({ cancelRestEnd: jest.fn() }));

const press = async (name: string) => fireRouterEvent.press(screen.getByRole("button", { name }));
const choose = async (name: string) => fireEvent.press(screen.getByRole("radio", { name }));

/** A first launch up to the Starter Program step: Gym Profile from a preset, no first Weigh-in. */
async function onboardTo(preset: GymProfilePresetId = "commercial"): Promise<AppDataApi> {
  const api = createAppDataApi(openTestDatabase());
  api.setWeightUnit("kg");
  api.setGoalProfile("Hypertrophy");
  api.setTrainingExperience("beginner");
  const Layout = () => (
    <AppDataProvider api={api}>
      <GymProfileGate>
        <Stack />
      </GymProfileGate>
    </AppDataProvider>
  );
  await renderRouter({ _layout: Layout, index: HomeRoute, "programs/[id]": ProgramRoute });
  await press({ commercial: "Commercial gym", "home-dumbbells": "Home dumbbells", bodyweight: "Bodyweight only", blank: "Blank" }[preset]);
  await press("Save and continue");
  await press("Skip");
  return api;
}

describe("the Starter Program that ends onboarding", () => {
  it("previews each Workout Template for three training days, until another number is chosen", async () => {
    await onboardTo();

    expect(screen.getByRole("header", { name: "Starter Program" })).toBeTruthy();
    expect(screen.getByText("Hypertrophy · beginner")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "3 days per week", checked: true })).toBeTruthy();
    expect(screen.getAllByRole("radio").map((r) => r.props.accessibilityLabel)).toEqual([
      "2 days per week",
      "3 days per week",
      "4 days per week",
      "5 days per week",
    ]);
    for (const name of ["Full Body A", "Full Body B", "Full Body C"]) expect(screen.getByRole("header", { name })).toBeTruthy();
    expect(screen.getAllByText("Barbell Squat")[0]).toBeTruthy();
    expect(screen.getAllByText("3 × 6–15 reps · rest 2:15")[0]).toBeTruthy();
    expect(screen.queryByText(/No Exercise for/)).toBeNull();
    expect(textProblems()).toEqual([]);

    await choose("4 days per week");

    for (const name of ["Upper A", "Lower A", "Upper B", "Lower B"]) expect(screen.getByRole("header", { name })).toBeTruthy();
    expect(screen.queryByRole("header", { name: "Full Body A" })).toBeNull();
  });

  it("becomes the active Program on Accept, with its first Workout Template as Next Up on Home", async () => {
    const api = await onboardTo();
    await choose("4 days per week");

    await press("Accept");

    expect(api.getActiveProgram()?.name).toBe("Starter Program");
    expect(screen.getByTestId("next-up")).toHaveTextContent("Upper A");
  });

  it("opens in the Program Builder on Edit, saved, with Home behind it", async () => {
    const api = await onboardTo();

    await press("Edit");

    expect(api.getActiveProgram()?.name).toBe("Starter Program");
    expect(screen.getByRole("header", { name: "Workout Templates" })).toBeTruthy();
    expect(screen.getByRole("header", { name: "Full Body A" })).toBeTruthy();

    await act(async () => testRouter.back());
    expect(screen.getByTestId("next-up")).toHaveTextContent("Full Body A");
  });

  it("is not saved on Skip", async () => {
    const api = await onboardTo();

    await press("Skip");

    expect(api.listPrograms()).toEqual([]);
    expect(screen.getByText("No Next Up yet. Create a Program to get started.")).toBeTruthy();
  });

  it("names the muscles the Gym Profile has no Exercise for", async () => {
    await onboardTo("bodyweight");

    expect(screen.getByText("No Exercise for biceps or calves with this Gym Profile. Choose Edit to add your own.")).toBeTruthy();
    expect(textProblems()).toEqual([]);
  });
});
