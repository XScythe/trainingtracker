import { fireEvent, render, screen, within } from "@testing-library/react-native";
import HomeScreen from "../app/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { textProblems } from "./support/rendered-text";

const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useRouter: () => ({ push: mockPush }),
}));
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));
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

  it.each([
    ["Programs", "/programs"],
    ["Exercises", "/exercises"],
    ["Gym Profiles", "/gym-profiles"],
  ])("opens %s", async (title, route) => {
    await renderHome();
    await fireEvent.press(screen.getByRole("button", { name: title }));
    expect(mockPush).toHaveBeenLastCalledWith(route);
  });

  it("puts starting the Next Up at the bottom of the screen", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    api.addWorkoutTemplate(program.id, "Upper A");
    await renderHome(api);
    const footer = within(screen.getByTestId("screen-footer"));
    expect(footer.getByRole("button", { name: "Start Upper A" })).toBeTruthy();
    expect(footer.getByRole("button", { name: "Start freestyle" })).toBeTruthy();
  });

  it("puts resuming an unfinished Session at the bottom, and nothing there while asking to discard it", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    api.startSession({ workoutTemplateId: null });
    await renderHome(api);
    expect(within(screen.getByTestId("screen-footer")).getByRole("button", { name: "Resume Freestyle" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Discard Freestyle" }));
    expect(screen.queryByTestId("screen-footer")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Keep Freestyle" }));
    expect(screen.getByTestId("screen-footer")).toBeTruthy();
  });

  it("writes everything in an allowed color pair, a family and a size, in each of its states", async () => {
    const empty = createAppDataApi(openTestDatabase(), []);
    await renderHome(empty);
    expect(textProblems()).toEqual([]);

    const bare = createAppDataApi(openTestDatabase(), []);
    bare.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    await renderHome(bare);
    expect(textProblems()).toEqual([]);

    const planned = createAppDataApi(openTestDatabase(), []);
    planned.addWorkoutTemplate(planned.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" }).id, "Upper A");
    await renderHome(planned);
    expect(textProblems()).toEqual([]);

    const unfinished = createAppDataApi(openTestDatabase(), []);
    unfinished.startSession({ workoutTemplateId: null });
    await renderHome(unfinished);
    expect(textProblems()).toEqual([]);
    await fireEvent.press(screen.getByRole("button", { name: "Discard Freestyle" }));
    expect(textProblems()).toEqual([]);
  });
});
