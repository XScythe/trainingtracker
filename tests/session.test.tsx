import { Stack } from "expo-router";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import HomeScreen from "../app/index";
import EditProgramRoute from "../app/programs/[id]";
import AddSessionExerciseRoute from "../app/sessions/[id]/add-exercise";
import SessionRoute from "../app/sessions/[id]/index";
import StartSessionRoute from "../app/sessions/start";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";

jest.setTimeout(60000);

const exercise = (name: string, loadType: LoadType = "external"): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: "dumbbell",
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: [],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType,
  unilateral: false,
  cues: [],
});

/** Home dumbbells active; a Hypertrophy Program with Upper A (Bench Press, Fly) and Lower A (Plank). */
const setup = (unit: "kg" | "lb" = "kg") => {
  const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press"), exercise("Fly"), exercise("Plank", "time")]);
  api.setWeightUnit(unit);
  api.createGymProfile(presetSettings("home-dumbbells"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  const lower = api.addWorkoutTemplate(program.id, "Lower A");
  api.addExerciseSlot(upper.id, "Bench_Press");
  api.addExerciseSlot(upper.id, "Fly");
  api.addExerciseSlot(lower.id, "Plank");
  return { api, program, upper, lower };
};

/** The app's Home and Session routes under a Stack, opened at `url`. */
const openAt = async (api: AppDataApi, url = "/") => {
  const Layout = () => (
    <AppDataProvider api={api}>
      <Stack />
    </AppDataProvider>
  );
  return renderRouter(
    {
      _layout: Layout,
      index: HomeScreen,
      "programs/[id]": EditProgramRoute,
      "sessions/start": StartSessionRoute,
      "sessions/[id]/index": SessionRoute,
      "sessions/[id]/add-exercise": AddSessionExerciseRoute,
    },
    { initialUrl: url },
  );
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const setLogTexts = () => screen.queryAllByTestId("set-log").map((e) => e.props.children as string);

describe("Session screen", () => {
  it("logs a set mid-Session: load, reps, Set Type and RIR, saved the moment it is recorded", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.getByText("Upper A")).toBeTruthy();
    expect(screen.queryAllByTestId("session-exercise-name").map((e) => e.props.children)).toEqual(["Bench Press", "Fly"]);
    expect(screen.getAllByText("3 × 6–15 reps · rest 2:30")).toHaveLength(2);

    await fireEvent.changeText(screen.getByLabelText("Load (kg) Bench Press"), "62.5");
    await fireEvent.changeText(screen.getByLabelText("Reps Bench Press"), "8");
    expect(screen.getByRole("radio", { name: "Working Bench Press" })).toBeChecked();
    await fireEvent.press(screen.getByRole("radio", { name: "Failure Bench Press" }));
    await fireEvent.press(screen.getByRole("radio", { name: "RIR 0 Bench Press" }));
    await press("Record set Bench Press");

    expect(setLogTexts()).toEqual(["1. 62.5 kg × 8 reps · failure · RIR 0"]);
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toMatchObject([
      { setType: "failure", measure: "reps", amount: 8, loadKg: 62.5, rir: 0 },
    ]);

    // The entry keeps its values for the next set; RIR is optional.
    await fireEvent.press(screen.getByRole("radio", { name: "Working Bench Press" }));
    await fireEvent.press(screen.getByRole("radio", { name: "No RIR Bench Press" }));
    await press("Record set Bench Press");
    expect(setLogTexts()).toEqual(["1. 62.5 kg × 8 reps · failure · RIR 0", "2. 62.5 kg × 8 reps · working"]);
    expect(api.getUnfinishedSession()?.exercises[0].setLogs[1]).toMatchObject({ setType: "working", rir: null });
  });

  it("groups a Superset's Exercises, with rest only after the last", async () => {
    const { api, upper } = setup();
    api.groupSuperset(
      upper.id,
      api.listExerciseSlots(upper.id).map((s) => s.id),
    );
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.getByTestId("superset")).toHaveAccessibleName("Superset Bench Press + Fly");
    expect(screen.getByText("3 × 6–15 reps")).toBeTruthy();
    expect(screen.getByText("3 × 6–15 reps · rest 2:30")).toBeTruthy();
  });

  it("records loads entered in lb as kg", async () => {
    const { api, upper } = setup("lb");
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(screen.getByLabelText("Load (lb) Fly"), "45");
    await fireEvent.changeText(screen.getByLabelText("Reps Fly"), "12");
    await press("Record set Fly");
    expect(setLogTexts()).toEqual(["1. 45 lb × 12 reps · working"]);
    expect(api.getUnfinishedSession()?.exercises[1].setLogs[0].loadKg).toBeCloseTo(20.41, 2);
  });

  it("will not record a set without reps", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.getByRole("button", { name: "Record set Bench Press" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Reps Bench Press"), "0");
    expect(screen.getByText("reps must be a whole number from 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Record set Bench Press" })).toBeDisabled();
  });

  it("logs time-held Exercises in seconds", async () => {
    const { api, lower } = setup();
    const session = api.startSession({ workoutTemplateId: lower.id });
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(screen.getByLabelText("Seconds Plank"), "45");
    await press("Record set Plank");
    expect(setLogTexts()).toEqual(["1. 45 s · working"]);
  });
});

describe("starting, finishing and resuming", () => {
  it("starts Next Up from Home, records two sets, finishes, and Next Up advances", async () => {
    const { api } = setup();
    await openAt(api);
    expect(screen.getByTestId("next-up")).toHaveTextContent("Upper A");
    await press("Start Upper A");
    await press("Start Session");
    expect(screen.getByText("Upper A")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Load (kg) Bench Press"), "60");
    await fireEvent.changeText(screen.getByLabelText("Reps Bench Press"), "10");
    await press("Record set Bench Press");
    await press("Record set Bench Press");
    expect(setLogTexts()).toHaveLength(2);
    await press("Finish Session");
    expect(screen).toHavePathname("/");
    expect(screen.getByTestId("next-up")).toHaveTextContent("Lower A");
    expect(api.getUnfinishedSession()).toBeNull();
  });

  it("starts any Workout Template from its Program", async () => {
    const { api, program, lower } = setup();
    await openAt(api, `/programs/${program.id}`);
    await press("Start Session Lower A");
    await press("Start Session");
    expect(screen.getByText("Lower A")).toBeTruthy();
    expect(screen.queryAllByTestId("session-exercise-name").map((e) => e.props.children)).toEqual(["Plank"]);
    expect(api.getUnfinishedSession()?.workoutTemplateId).toBe(lower.id);
  });

  it("can switch the active Gym Profile at start", async () => {
    const { api } = setup();
    const commercial = api.createGymProfile(presetSettings("commercial"));
    await openAt(api, "/sessions/start");
    expect(screen.getByText("Freestyle")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Home dumbbells" })).toBeChecked();
    await fireEvent.press(screen.getByRole("radio", { name: commercial.name }));
    await press("Start Session");
    expect(api.getActiveGymProfile()?.id).toBe(commercial.id);
  });

  it("starts freestyle and adds Exercises from the library as you go", async () => {
    const { api } = setup();
    await openAt(api);
    await press("Start freestyle");
    await press("Start Session");
    expect(screen.getByText("Freestyle")).toBeTruthy();
    expect(screen.getByText("No Exercises yet.")).toBeTruthy();
    await press("Add Exercise");
    await press("Add Plank");
    expect(screen.queryAllByTestId("session-exercise-name").map((e) => e.props.children)).toEqual(["Plank"]);
    await fireEvent.changeText(screen.getByLabelText("Seconds Plank"), "60");
    await press("Record set Plank");
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toHaveLength(1);
  });

  it("offers the unfinished Session for resume on launch, or to discard it", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", amount: 9, loadKg: 60, rir: 1 });
    await openAt(api);
    expect(screen.getByText("Unfinished Session")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start Upper A" })).toBeNull();
    await press("Resume Upper A");
    expect(screen).toHavePathname(`/sessions/${session.id}`);
    expect(setLogTexts()).toEqual(["1. 60 kg × 9 reps · working · RIR 1"]);
  });

  it("discards the unfinished Session from Home", async () => {
    const { api, upper } = setup();
    api.startSession({ workoutTemplateId: upper.id });
    await openAt(api);
    await press("Discard Upper A");
    expect(screen.queryByText("Unfinished Session")).toBeNull();
    expect(api.getUnfinishedSession()).toBeNull();
    expect(screen.getByRole("button", { name: "Start Upper A" })).toBeTruthy();
  });

  it("will not start a second Session while one is unfinished", async () => {
    const { api, lower } = setup();
    const session = api.startSession();
    await openAt(api, `/sessions/start?workoutTemplateId=${lower.id}`);
    expect(screen.getByText("Finish or discard the unfinished Session first.")).toBeTruthy();
    await press("Resume Freestyle");
    expect(screen).toHavePathname(`/sessions/${session.id}`);
  });
});
