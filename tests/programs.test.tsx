import { fireEvent, render, screen, within } from "@testing-library/react-native";
import EditProgramRoute from "../app/programs/[id]";
import ProgramsRoute from "../app/programs/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";

const mockRoute = { id: "" };
const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockRoute,
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
  useFocusEffect: () => undefined,
}));
jest.setTimeout(60000);

const newApi = () => createAppDataApi(openTestDatabase(), []);
const renderWith = async (api: ReturnType<typeof newApi>, element: React.ReactElement) =>
  render(<AppDataProvider api={api}>{element}</AppDataProvider>);
const templateNames = () => screen.getAllByTestId("workout-template-name").map((t) => within(t).getByText(/./).props.children);

describe("Programs screen", () => {
  it("creates a Program with a chosen Goal Profile and opens it", async () => {
    const api = newApi();
    await renderWith(api, <ProgramsRoute />);
    expect(screen.getByText("No Programs yet.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "New Program" }));
    await fireEvent.changeText(screen.getByLabelText("Program name"), "Upper Lower");
    await fireEvent.press(screen.getByRole("radio", { name: "Strength" }));
    expect(screen.getByRole("radio", { name: "Strength", checked: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Create Program" }));
    const [created] = api.listPrograms();
    expect(created).toMatchObject({ name: "Upper Lower", goalProfile: "Strength", active: true });
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/programs/[id]", params: { id: created.id } });
  });

  it("offers the five Goal Profiles and keeps Create disabled without a name", async () => {
    await renderWith(newApi(), <ProgramsRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "New Program" }));
    expect(screen.getAllByRole("radio").map((r) => r.props.accessibilityLabel)).toEqual([
      "Strength",
      "Hypertrophy",
      "Muscular Endurance",
      "Fat Loss",
      "General Fitness",
    ]);
    expect(screen.getByRole("button", { name: "Create Program", disabled: true })).toBeTruthy();
  });

  it("activates, deactivates and deletes Programs", async () => {
    const api = newApi();
    const a = api.createProgram({ name: "Alpha", goalProfile: "Strength" });
    const b = api.createProgram({ name: "Beta", goalProfile: "Fat Loss" });
    await renderWith(api, <ProgramsRoute />);
    expect(screen.getByText("Alpha (active)")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Activate Beta" }));
    expect(api.getActiveProgram()?.id).toBe(b.id);
    expect(screen.getByText("Beta (active)")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Deactivate Beta" }));
    expect(api.getActiveProgram()).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Delete Alpha" }));
    expect(api.getProgram(a.id)).toBeNull();
    expect(screen.queryByText(/Alpha/)).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Edit Beta" }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/programs/[id]", params: { id: b.id } });
  });
});

describe("Program editor", () => {
  const withProgram = () => {
    const api = newApi();
    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    mockRoute.id = program.id;
    return { api, program };
  };

  it("renames the Program and changes its Goal Profile", async () => {
    const { api, program } = withProgram();
    await renderWith(api, <EditProgramRoute />);
    await fireEvent.changeText(screen.getByLabelText("Program name"), "Peaking");
    await fireEvent.press(screen.getByRole("radio", { name: "Strength" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save Program" }));
    expect(api.getProgram(program.id)).toMatchObject({ name: "Peaking", goalProfile: "Strength" });
  });

  it("adds, renames, reorders, duplicates and deletes Workout Templates", async () => {
    const { api, program } = withProgram();
    await renderWith(api, <EditProgramRoute />);
    expect(screen.getByText("No Workout Templates yet.")).toBeTruthy();
    for (const name of ["Upper A", "Lower A"]) {
      await fireEvent.changeText(screen.getByLabelText("New Workout Template name"), name);
      await fireEvent.press(screen.getByRole("button", { name: "Add Workout Template" }));
    }
    expect(templateNames()).toEqual(["Upper A", "Lower A"]);

    await fireEvent.press(screen.getByRole("button", { name: "Move down Upper A" }));
    expect(templateNames()).toEqual(["Lower A", "Upper A"]);
    await fireEvent.press(screen.getByRole("button", { name: "Move up Upper A" }));
    expect(templateNames()).toEqual(["Upper A", "Lower A"]);
    expect(screen.getByRole("button", { name: "Move up Upper A", disabled: true })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Move down Lower A", disabled: true })).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Rename Lower A" }));
    await fireEvent.changeText(screen.getByLabelText("Workout Template name"), "Legs");
    await fireEvent.press(screen.getByRole("button", { name: "Save name" }));
    expect(templateNames()).toEqual(["Upper A", "Legs"]);

    await fireEvent.press(screen.getByRole("button", { name: "Duplicate Upper A" }));
    expect(templateNames()).toEqual(["Upper A", "Upper A copy", "Legs"]);

    await fireEvent.press(screen.getByRole("button", { name: "Delete Upper A copy" }));
    expect(templateNames()).toEqual(["Upper A", "Legs"]);
    expect(api.listWorkoutTemplates(program.id).map((t) => t.name)).toEqual(["Upper A", "Legs"]);
  });

  it("cancels a rename", async () => {
    const { api, program } = withProgram();
    api.addWorkoutTemplate(program.id, "Upper A");
    await renderWith(api, <EditProgramRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Rename Upper A" }));
    await fireEvent.changeText(screen.getByLabelText("Workout Template name"), "Push");
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
    expect(templateNames()).toEqual(["Upper A"]);
  });

  it("reports an unknown Program", async () => {
    mockRoute.id = "nope";
    await renderWith(newApi(), <EditProgramRoute />);
    expect(screen.getByText("Program not found.")).toBeTruthy();
  });
});
