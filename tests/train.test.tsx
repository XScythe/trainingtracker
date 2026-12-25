import { fireEvent, render, screen } from "@testing-library/react-native";
import TrainScreen from "../app/(tabs)/(train)/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { kg } from "../src/domain/units";
import { textProblems } from "./support/rendered-text";

const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useRouter: () => ({ push: mockPush }),
}));
jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: "light" } }));
jest.setTimeout(60000);

const squat: BundledExercise = {
  id: "Barbell_Squat",
  name: "Barbell Squat",
  equipment: "barbell",
  level: null,
  category: "strength",
  primaryMuscles: ["quadriceps"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "squat",
  equipmentCategories: [],
  loadType: "external",
  unilateral: false,
  cues: [],
};

const renderTrain = async (api = createAppDataApi(openTestDatabase(), [])) => {
  await render(
    <AppDataProvider api={api}>
      <TrainScreen />
    </AppDataProvider>,
  );
  return api;
};

describe("TrainScreen", () => {
  it("prompts to create a Program when none is active", async () => {
    await renderTrain();
    expect(screen.getByText("Next Up")).toBeTruthy();
    expect(screen.getByText(/No Next Up yet\. Create a Program/)).toBeTruthy();
    expect(screen.getByText("No Sessions yet.")).toBeTruthy();
  });

  it("shows the active Program's Next Up", async () => {
    const api = createAppDataApi(openTestDatabase(), [squat]);
    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    const upper = api.addWorkoutTemplate(program.id, "Upper A");
    api.addWorkoutTemplate(program.id, "Lower A");
    await renderTrain(api);
    expect(screen.getByText("Upper A")).toBeTruthy();
    expect(screen.getByText("No Exercise Slots yet · Upper Lower")).toBeTruthy();
    await screen.unmount();

    const { sets } = api.addExerciseSlot(upper.id, squat.id);
    await renderTrain(api);
    expect(screen.getByText(`1 Exercise · ${sets} sets · Upper Lower`)).toBeTruthy();
    expect(screen.queryByText(/No Next Up yet/)).toBeNull();
  });

  it("asks for a Workout Template when the active Program has none", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    await renderTrain(api);
    expect(screen.getByText("Add a Workout Template to Upper Lower.")).toBeTruthy();
  });

  it("offers the way out when nothing is planned: a Program to create, or one to give a Workout Template", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    await renderTrain(api);
    await fireEvent.press(screen.getByRole("button", { name: "Create a Program" }));
    expect(mockPush).toHaveBeenLastCalledWith("/programs");
    await screen.unmount();

    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    await renderTrain(api);
    await fireEvent.press(screen.getByRole("button", { name: "Edit Program" }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/programs/[id]", params: { id: program.id } });
  });

  it("starts the Next Up, or a freestyle Session, from its card", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Upper A");
    await renderTrain(api);
    await fireEvent.press(screen.getByRole("button", { name: "Start Upper A" }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/sessions/start", params: { workoutTemplateId: template.id } });
    await fireEvent.press(screen.getByRole("button", { name: "Start freestyle" }));
    expect(mockPush).toHaveBeenLastCalledWith("/sessions/start");
  });

  it("offers Continue in place of Start while a Session is unfinished, and Discard only after asking", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    const session = api.startSession({ workoutTemplateId: null });
    await renderTrain(api);
    await fireEvent.press(screen.getByRole("button", { name: "Continue Freestyle" }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/sessions/[id]", params: { id: session.id } });
    expect(screen.queryByRole("button", { name: "Start freestyle" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Discard Freestyle" }));
    expect(screen.queryByRole("button", { name: "Continue Freestyle" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Keep Freestyle" }));
    await fireEvent.press(screen.getByRole("button", { name: "Discard Freestyle" }));
    await fireEvent.press(screen.getByRole("button", { name: "Discard Session Freestyle" }));
    expect(api.getUnfinishedSession()).toBeNull();
    expect(screen.getByText("Next Up")).toBeTruthy();
  });

  it("lists finished Sessions below the card, and opens the one pressed in its Session Report", async () => {
    const api = createAppDataApi(openTestDatabase(), [squat]);
    const done = api.startSession({ workoutTemplateId: null });
    api.recordSetLog(api.addSessionExercise(done.id, squat.id).id, {
      setType: "working",
      measure: "reps",
      amount: 5,
      loadKg: kg(100),
      rir: null,
    });
    api.finishSession(done.id);
    await renderTrain(api);
    const row = screen.getByTestId("history-session");
    expect(row).toHaveTextContent(/Freestyle.*1 Hard Set/);
    await fireEvent.press(row);
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/sessions/[id]/report", params: { id: done.id } });
  });

  it("shows on which days of this week a Session was done", async () => {
    // Wednesday 11 March 2026.
    const now = jest.spyOn(Date, "now").mockReturnValue(new Date(2026, 2, 11, 12).getTime());
    const api = createAppDataApi(openTestDatabase(), []);
    const doneOn = (day: number) => {
      now.mockReturnValue(new Date(2026, 2, day, 12).getTime());
      api.finishSession(api.startSession({ workoutTemplateId: null }).id);
      now.mockReturnValue(new Date(2026, 2, 11, 12).getTime());
    };
    doneOn(8);
    await renderTrain(api);
    expect(screen.getByLabelText("This week: no Sessions yet")).toBeTruthy();
    await screen.unmount();

    doneOn(9);
    doneOn(11);
    await renderTrain(api);
    expect(screen.getByLabelText("This week: Sessions on Monday, Wednesday")).toBeTruthy();
    now.mockRestore();
  });

  it("writes everything in an allowed color pair, a family and a size, in each of its states", async () => {
    const empty = createAppDataApi(openTestDatabase(), []);
    await renderTrain(empty);
    expect(textProblems()).toEqual([]);

    const bare = createAppDataApi(openTestDatabase(), []);
    bare.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    await renderTrain(bare);
    expect(textProblems()).toEqual([]);

    const planned = createAppDataApi(openTestDatabase(), []);
    planned.addWorkoutTemplate(planned.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" }).id, "Upper A");
    await renderTrain(planned);
    expect(textProblems()).toEqual([]);

    const unfinished = createAppDataApi(openTestDatabase(), []);
    unfinished.startSession({ workoutTemplateId: null });
    await renderTrain(unfinished);
    expect(textProblems()).toEqual([]);
    await fireEvent.press(screen.getByRole("button", { name: "Discard Freestyle" }));
    expect(textProblems()).toEqual([]);
  });
});
