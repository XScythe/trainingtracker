import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { ExerciseLibraryScreen } from "../src/components/ExerciseLibraryScreen";
import { GymProfileGate } from "../src/components/GymProfileGate";
import { createAppDataApi, type Exercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";

jest.mock("expo-router", () => {
  const { Pressable } = jest.requireActual("react-native");
  return { Link: ({ children }: { children: unknown }) => <Pressable>{children as never}</Pressable> };
});
jest.setTimeout(60000);

const ex = (id: string, name: string, equipment: string | null): Exercise => ({
  id, name, equipment, level: null, category: "strength", primaryMuscles: ["x"], secondaryMuscles: [], instructions: [],
});
const exercises = [ex("curl", "Dumbbell Curl", "dumbbell"), ex("squat", "Barbell Squat", "barbell")];

describe("GymProfileGate", () => {
  it("creates the first Gym Profile from a preset during onboarding", async () => {
    const api = createAppDataApi(openTestDatabase(), exercises);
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
    await fireEvent(screen.getByLabelText("Show all exercises"), "valueChange", true);
    expect(screen.getByText("Barbell Squat")).toBeTruthy();
  });
});
