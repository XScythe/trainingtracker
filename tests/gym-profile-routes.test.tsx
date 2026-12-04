import { fireEvent, render, screen } from "@testing-library/react-native";
import EditGymProfileRoute from "../app/gym-profiles/[id]";
import GymProfilesRoute from "../app/gym-profiles/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { GymProfilesScreen } from "../src/components/GymProfilesScreen";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";

const mockRoute = { id: "1" };
const mockBack = jest.fn();

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockRoute,
  useRouter: () => ({ back: mockBack, push: jest.fn() }),
  useFocusEffect: () => undefined,
}));
jest.setTimeout(60000);

const withProfile = () => {
  const api = createAppDataApi(openTestDatabase(), []);
  const profile = api.createGymProfile({ ...presetSettings("blank"), name: "Garage" });
  return { api, profile };
};

describe("Gym Profile routes", () => {
  it("list route is the Gym Profiles screen", () => {
    expect(GymProfilesRoute).toBe(GymProfilesScreen);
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
