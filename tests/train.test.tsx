import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import TrainScreen from "../app/(tabs)/(train)/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { trainChanged } from "../src/components/trainChanged";
import { createAppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { presetSettings } from "../src/domain/gym-profile";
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
    expect(screen.getByText(/^Take a ready-made Program, or build your own\./)).toBeTruthy();
    expect(screen.getByText("No Sessions yet.")).toBeTruthy();
  });

  it("shows the active Program's Next Up", async () => {
    const api = createAppDataApi(openTestDatabase(), [squat]);
    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    const upper = api.addWorkoutTemplate(program.id, "Upper A");
    api.addWorkoutTemplate(program.id, "Lower A");
    await renderTrain(api);
    expect(screen.getByText("Upper A")).toBeTruthy();
    expect(screen.getByText("No Exercises yet · Upper Lower")).toBeTruthy();
    // An empty Workout Template is filled, not started.
    expect(screen.queryByRole("button", { name: "Start Upper A" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Add Exercises" }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/workout-templates/[id]", params: { id: upper.id } });
    await screen.unmount();

    const { sets } = api.addExerciseSlot(upper.id, squat.id);
    await renderTrain(api);
    expect(screen.getByText(`1 Exercise · ${sets} sets · Upper Lower`)).toBeTruthy();
    expect(screen.queryByText(/Nothing planned yet/)).toBeNull();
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
    expect(mockPush).toHaveBeenLastCalledWith("/programs/new");
    await screen.unmount();

    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    await renderTrain(api);
    await fireEvent.press(screen.getByRole("button", { name: "Edit Program" }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/programs/[id]", params: { id: program.id } });
  });

  it("offers the choice of a Program when none of them is active", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    api.setActiveProgram(null);
    await renderTrain(api);
    await fireEvent.press(screen.getByRole("button", { name: "Choose a Program" }));
    expect(mockPush).toHaveBeenLastCalledWith("/programs");
    expect(screen.queryByRole("button", { name: "Create a Program" })).toBeNull();
  });

  it("offers the Starter Program first once it is known what it is built for", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    await renderTrain(api);
    expect(screen.queryByRole("button", { name: "See a Starter Program" })).toBeNull();
    await screen.unmount();

    api.setGoalProfile("Hypertrophy");
    api.setTrainingExperience("beginner");
    api.createGymProfile(presetSettings("commercial"));
    await renderTrain(api);
    await fireEvent.press(screen.getByRole("button", { name: "See a Starter Program" }));
    expect(mockPush).toHaveBeenLastCalledWith("/programs/starter");
  });

  it("says how many sets an unfinished Session has", async () => {
    const api = createAppDataApi(openTestDatabase(), [squat]);
    const session = api.startSession({ workoutTemplateId: null });
    const added = api.addSessionExercise(session.id, squat.id);
    await renderTrain(api);
    expect(screen.queryByText(/done$/)).toBeNull();
    await screen.unmount();
    api.recordSetLog(added.id, { setType: "working", measure: "reps", amount: 5, loadKg: kg(100), rir: null });
    await renderTrain(api);
    expect(screen.getByText("1 set done")).toBeTruthy();
  });

  it("heads the past Sessions by month", async () => {
    const now = jest.spyOn(Date, "now");
    const api = createAppDataApi(openTestDatabase(), []);
    for (const [month, day] of [
      [1, 20],
      [2, 2],
      [2, 9],
    ] as const) {
      now.mockReturnValue(new Date(2026, month, day, 12).getTime());
      api.finishSession(api.startSession({ workoutTemplateId: null }).id);
    }
    await renderTrain(api);
    expect(screen.getAllByText("March 2026")).toHaveLength(1);
    expect(screen.getAllByText("February 2026")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Open Freestyle Mon, 9 Mar 2026, 0 Hard Sets" })).toBeTruthy();
    now.mockRestore();
  });

  it("reads a long history as it is scrolled, and keeps what was reached when a Session changes", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    const ids = Array.from({ length: 70 }, () => {
      const { id } = api.startSession({ workoutTemplateId: null });
      api.finishSession(id);
      return id;
    });
    const list = jest.spyOn(api, "listSessions");
    const read = () => list.mock.results.map(({ value }) => (value as unknown[]).length);
    await renderTrain(api);
    expect(read()).toEqual([30]);
    const reachEnd = () => fireEvent(screen.getAllByTestId("history-session")[0], "endReached", { distanceFromEnd: 0 });
    await reachEnd();
    await reachEnd();
    // All were read: reaching the end again finds nothing more.
    await reachEnd();
    expect(read()).toEqual([30, 30, 10, 0]);
    api.deleteSession(ids[0]);
    await act(async () => trainChanged(api));
    expect(read().at(-1)).toBe(69);
    list.mockRestore();
  });

  it("starts the Next Up, or a freestyle Session, from its card", async () => {
    const api = createAppDataApi(openTestDatabase(), [squat]);
    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Upper A");
    api.addExerciseSlot(template.id, squat.id);
    await renderTrain(api);
    await fireEvent.press(screen.getByRole("button", { name: "Start Upper A" }));
    const started = api.getUnfinishedSession()!;
    expect(started.workoutTemplateId).toBe(template.id);
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/sessions/[id]", params: { id: started.id } });
    api.discardSession(started.id);
    await fireEvent.press(screen.getByRole("button", { name: "Start freestyle" }));
    const freestyle = api.getUnfinishedSession()!;
    expect(freestyle.workoutTemplateId).toBeNull();
    // The second press of two starts and opens nothing more.
    mockPush.mockClear();
    await fireEvent.press(screen.getByRole("button", { name: "Start freestyle" }));
    expect(mockPush).not.toHaveBeenCalled();
    expect(api.getUnfinishedSession()?.id).toBe(freestyle.id);
  });

  it("asks which Gym Profile first, where there are several", async () => {
    const api = createAppDataApi(openTestDatabase(), [squat]);
    const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Upper A");
    api.addExerciseSlot(template.id, squat.id);
    for (const preset of ["commercial", "home-dumbbells"] as const) api.createGymProfile(presetSettings(preset));
    await renderTrain(api);
    await fireEvent.press(screen.getByRole("button", { name: "Start Upper A" }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/sessions/start", params: { workoutTemplateId: template.id } });
    await fireEvent.press(screen.getByRole("button", { name: "Start freestyle" }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/sessions/start", params: {} });
    expect(api.getUnfinishedSession()).toBeNull();
  });

  it("offers Continue in place of Start while a Session is unfinished, and Discard only after asking", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    const session = api.startSession({ workoutTemplateId: null });
    await renderTrain(api);
    await fireEvent.press(screen.getByRole("button", { name: "Continue Freestyle" }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/sessions/[id]", params: { id: session.id } });
    expect(screen.queryByRole("button", { name: "Start freestyle" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Discard Freestyle" }));
    // The question comes over the card, which stays as it was.
    expect(within(screen.getByTestId("bottom-sheet")).getByText("Discard Freestyle?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue Freestyle" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Keep Freestyle" }));
    await fireEvent.press(screen.getByRole("button", { name: "Discard Freestyle" }));
    await fireEvent.press(screen.getByRole("button", { name: "Discard Session Freestyle" }));
    expect(api.getUnfinishedSession()).toBeNull();
    expect(screen.getByText("Next Up")).toBeTruthy();
  });

  it("drops a Session deleted on the screen over it at once, before it is back in view", async () => {
    const api = createAppDataApi(openTestDatabase(), []);
    const done = api.startSession({ workoutTemplateId: null });
    api.finishSession(done.id);
    await renderTrain(api);
    expect(screen.getByTestId("history-session")).toBeTruthy();
    api.deleteSession(done.id);
    await act(async () => trainChanged(api));
    expect(screen.queryByTestId("history-session")).toBeNull();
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
    expect(row).toHaveTextContent(/Freestyle.*1Hard Set$/);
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
    await screen.unmount();

    api.setFirstWeekday(6);
    await renderTrain(api);
    expect(screen.getByLabelText("This week: Sessions on Sunday, Monday, Wednesday")).toBeTruthy();
    expect(screen.getByTestId("week-strip")).toHaveTextContent(/^S.*M.*T.*W.*T.*F.*S.*$/);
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
