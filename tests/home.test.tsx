import { render, screen } from "@testing-library/react-native";
import HomeScreen from "../app/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";

jest.mock("expo-router", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    Link: ({ children, href }: { children: unknown; href: string }) => <Text accessibilityHint={href}>{children as never}</Text>,
    useFocusEffect: () => undefined,
    useRouter: () => ({ push: jest.fn() }),
  };
});
jest.setTimeout(60000);

const renderHome = async (api = createAppDataApi(openTestDatabase(), [])) => {
  await render(
    <AppDataProvider api={api}>
      <HomeScreen />
    </AppDataProvider>,
  );
  return api;
};

describe("HomeScreen", () => {
  it("prompts to create a Program when none is active", async () => {
    await renderHome();
    expect(screen.getByText("Next Up")).toBeTruthy();
    expect(screen.getByText(/No Next Up yet\. Create a Program/)).toBeTruthy();
    expect(screen.getByText("Programs")).toBeTruthy();
  });

  it("shows the active Program's Next Up", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    api.addWorkoutTemplate(program.id, "Upper A");
    api.addWorkoutTemplate(program.id, "Lower A");
    await renderHome(api);
    expect(screen.getByText("Upper A")).toBeTruthy();
    expect(screen.getByText("Upper Lower · Hypertrophy")).toBeTruthy();
    expect(screen.queryByText(/No Next Up yet/)).toBeNull();
  });

  it("asks for a Workout Template when the active Program has none", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    await renderHome(api);
    expect(screen.getByText("Add a Workout Template to Upper Lower.")).toBeTruthy();
  });
});
