import { act, fireEvent, render, screen } from "@testing-library/react-native";
import EditGymProfileRoute from "../app/(tabs)/(train)/gym-profiles/[id]";
import GymProfilesRoute from "../app/(tabs)/(train)/gym-profiles/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { UNDO_MS } from "../src/components/useUndoableDelete";
import { presetSettings } from "../src/domain/gym-profile";

const mockRoute = { id: "1" };
const mockBack = jest.fn();
const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockRoute,
  useRouter: () => ({ back: mockBack, push: mockPush }),
  useFocusEffect: () => undefined,
}));
jest.setTimeout(60000);

const withProfile = () => {
  const api = createAppDataApi(openTestDatabase(), []);
  const profile = api.createGymProfile({ ...presetSettings("blank"), name: "Garage" });
  return { api, profile };
};

describe("Gym Profile routes", () => {
  it("list route shows the saved Gym Profiles", async () => {
    const { api } = withProfile();
    await render(
      <AppDataProvider api={api}>
        <GymProfilesRoute />
      </AppDataProvider>,
    );
    expect(screen.getByText(/^Garage/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit Garage, active" })).toBeTruthy();
  });

  const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
  const showList = async () => {
    const { api, profile } = withProfile();
    const second = api.createGymProfile({ ...presetSettings("commercial"), name: "Work" });
    await render(
      <AppDataProvider api={api}>
        <GymProfilesRoute />
      </AppDataProvider>,
    );
    return { api, profile, second };
  };

  it("marks the active one, and activates and duplicates another from its menu", async () => {
    const { api, second } = await showList();
    expect(screen.getByRole("button", { name: "Edit Garage, active" })).toBeTruthy();
    await press("More options Garage");
    expect(screen.queryByRole("button", { name: "Make active Garage" })).toBeNull();
    await press("Close");
    await press("More options Work");
    await press("Make active Work");
    expect(api.getActiveGymProfile()?.id).toBe(second.id);
    expect(screen.getByRole("button", { name: "Edit Work, active" })).toBeTruthy();
    await press("More options Work");
    await press("Duplicate Work");
    expect(api.listGymProfiles()).toHaveLength(3);
  });

  it("deletes from the menu with an undo, for good when its time is up, and never the last one", async () => {
    jest.useFakeTimers();
    const { api, second } = await showList();
    await press("More options Work");
    await press("Delete Work");
    expect(screen.queryByRole("button", { name: "Edit Work" })).toBeNull();
    await press("Undo");
    expect(screen.getByRole("button", { name: "Edit Work" })).toBeTruthy();
    await press("More options Work");
    await press("Delete Work");
    await act(async () => jest.advanceTimersByTime(UNDO_MS));
    expect(api.listGymProfiles().map((p) => p.id)).not.toContain(second.id);
    await press("More options Garage");
    expect(screen.queryByRole("button", { name: "Delete Garage" })).toBeNull();
    jest.useRealTimers();
  });

  it("opens one to be made from a preset", async () => {
    const { api } = await showList();
    await press("New Gym Profile");
    await press("Home dumbbells");
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/gym-profiles/[id]", params: { id: "new", preset: "home-dumbbells" } });
    // It is there once it is saved (tests/leave-guard.test.tsx).
    expect(api.listGymProfiles().map((p) => p.name)).not.toContain("Home dumbbells");
  });

  it("edit route saves the changed Gym Profile and goes back", async () => {
    const { api, profile } = withProfile();
    mockRoute.id = String(profile.id);
    await render(
      <AppDataProvider api={api}>
        <EditGymProfileRoute />
      </AppDataProvider>,
    );
    await fireEvent.changeText(screen.getByLabelText("Name"), "Garage gym");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(api.listGymProfiles().find((p) => p.id === profile.id)?.name).toBe("Garage gym");
    expect(mockBack).toHaveBeenCalled();
  });

  it("edit route reports an unknown Gym Profile", async () => {
    const { api } = withProfile();
    mockRoute.id = "999";
    await render(
      <AppDataProvider api={api}>
        <EditGymProfileRoute />
      </AppDataProvider>,
    );
    expect(screen.getByText("Gym Profile not found.")).toBeTruthy();
  });
});
