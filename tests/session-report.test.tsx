import { Stack } from "expo-router";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import HomeScreen from "../app/index";
import HistorySessionRoute from "../app/history/[id]";
import HistoryRoute from "../app/history/index";
import SessionRoute from "../app/sessions/[id]/index";
import SessionReportRoute from "../app/sessions/[id]/report";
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

/** A Hypertrophy Program with Upper A (Bench Press, Plank) and Lower A (Fly). */
const setup = (unit: "kg" | "lb" = "kg") => {
  const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press"), exercise("Fly"), exercise("Plank", "time")]);
  api.setWeightUnit(unit);
  api.createGymProfile(presetSettings("home-dumbbells"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  const lower = api.addWorkoutTemplate(program.id, "Lower A");
  api.addExerciseSlot(upper.id, "Bench_Press");
  api.addExerciseSlot(upper.id, "Plank");
  api.addExerciseSlot(lower.id, "Fly");
  return { api, upper, lower };
};

const MINUTE = 60_000;
let clock = Date.UTC(2026, 2, 2, 18);
beforeEach(() => {
  clock = Date.UTC(2026, 2, 2, 18);
  jest.spyOn(Date, "now").mockImplementation(() => clock);
});
afterEach(() => jest.restoreAllMocks());

/** A finished Session of `templateId` on its own day: Bench Press sets of [kg, reps], then a 45 s plank. */
const perform = (api: AppDataApi, templateId: string, sets: [number, number][]) => {
  const session = api.startSession({ workoutTemplateId: templateId });
  const [first] = session.exercises;
  for (const [loadKg, amount] of sets) {
    api.recordSetLog(first.id, { setType: "working", amount, loadKg, rir: null });
  }
  clock += 52 * MINUTE;
  api.finishSession(session.id);
  clock += 24 * 60 * MINUTE;
  return session.id;
};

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
      "history/index": HistoryRoute,
      "history/[id]": HistorySessionRoute,
      "sessions/[id]/index": SessionRoute,
      "sessions/[id]/report": SessionReportRoute,
    },
    { initialUrl: url },
  );
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const setLogTexts = () => screen.queryAllByTestId("set-log").map((e) => [e.props.children].flat().join(""));
const texts = (testID: string) => screen.queryAllByTestId(testID).map((e) => e.props.children as string);

describe("the Session Report", () => {
  it("opens when a Session is finished, with duration, Hard Sets and volume, and nothing to compare for a first Session", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "warm-up", amount: 10, loadKg: 40, rir: null });
    api.recordSetLog(session.exercises[0].id, { setType: "working", amount: 8, loadKg: 60, rir: null });
    api.recordSetLog(session.exercises[0].id, { setType: "failure", amount: 6, loadKg: 60, rir: 0 });
    clock += 52 * MINUTE;
    await openAt(api, `/sessions/${session.id}`);
    await press("Finish Session");

    expect(screen).toHavePathname(`/sessions/${session.id}/report`);
    expect(screen.getByText("Upper A")).toBeTruthy();
    expect(screen.getByTestId("report-duration")).toHaveTextContent("Duration: 52 min");
    expect(screen.getByTestId("report-hard-sets")).toHaveTextContent("Hard Sets: 2");
    expect(screen.getByTestId("report-volume")).toHaveTextContent("Total volume: 840 kg");
    expect(screen.getByText("First Upper A Session: nothing to compare with yet.")).toBeTruthy();
    expect(screen.getByText("2 Hard Sets · 840 kg")).toBeTruthy();
    expect(screen.queryAllByTestId("report-comparison")).toHaveLength(0);

    await press("Done");
    expect(screen).toHavePathname("/");
  });

  it("compares each Exercise with the previous Session of the same Workout Template, better or worse", async () => {
    const { api, upper, lower } = setup();
    perform(api, upper.id, [
      [60, 8],
      [60, 8],
    ]);
    perform(api, lower.id, [[20, 12]]);
    const second = perform(api, upper.id, [
      [62.5, 6],
      [62.5, 6],
    ]);
    await openAt(api, `/sessions/${second}/report`);
    expect(texts("report-comparison")).toEqual(["Load 62.5 kg, better than 60 kg", "Reps 12, worse than 16"]);
    expect(screen.queryByText(/nothing to compare/)).toBeNull();
  });

  it("shows loads in the user's unit", async () => {
    const { api, upper } = setup("lb");
    const id = perform(api, upper.id, [[45, 10]]);
    await openAt(api, `/sessions/${id}/report`);
    expect(screen.getByTestId("report-volume")).toHaveTextContent("Total volume: 992.1 lb");
  });
});

describe("History", () => {
  it("lists Sessions newest first, and opening one shows its Set Logs", async () => {
    const { api, upper, lower } = setup();
    perform(api, upper.id, [
      [60, 8],
      [65, 6],
    ]);
    perform(api, lower.id, [[20, 12]]);
    await openAt(api);
    await fireEvent.press(screen.getByText("History"));
    expect(screen).toHavePathname("/history");
    const rows = screen.getAllByTestId("history-session");
    expect(rows.map((r) => r.props.accessibilityLabel)).toEqual(["Open Lower A Tue, 3 Mar 2026", "Open Upper A Mon, 2 Mar 2026"]);

    await fireEvent.press(rows[1]);
    expect(screen.getByText("Upper A")).toBeTruthy();
    expect(screen.getByText(/Mon, 2 Mar 2026 · 52 min/)).toBeTruthy();
    expect(texts("history-exercise-name")).toEqual(["Bench Press", "Plank"]);
    expect(setLogTexts()).toEqual(["1. 60 kg × 8 reps · working", "2. 65 kg × 6 reps · working"]);
    await press("Session Report");
    expect(screen).toHavePathname(`/sessions/${api.listSessions()[1].id}/report`);
  });

  it("says so when there are no Sessions, and leaves out the unfinished one", async () => {
    const { api, upper } = setup();
    api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, "/history");
    expect(screen.getByText("No Sessions yet.")).toBeTruthy();
  });
});

describe("editing past Sessions", () => {
  const detail = async () => {
    const { api, upper, lower } = setup();
    const id = perform(api, upper.id, [
      [60, 8],
      [60, 7],
    ]);
    await openAt(api, "/history");
    await fireEvent.press(screen.getByTestId("history-session"));
    return { api, id, upper, lower };
  };

  it("edits a Set Log: its load, reps, Set Type and RIR", async () => {
    const { api, id } = await detail();
    await press("Edit set 1 Bench Press");
    expect(screen.getByLabelText("Load (kg) set 1 Bench Press").props.value).toBe("60");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Bench Press"), "62.5");
    await fireEvent.changeText(screen.getByLabelText("Reps set 1 Bench Press"), "9");
    await fireEvent.press(screen.getByRole("radio", { name: "Failure set 1 Bench Press" }));
    await fireEvent.press(screen.getByRole("radio", { name: "RIR 0 set 1 Bench Press" }));
    await press("Save set 1 Bench Press");

    expect(setLogTexts()).toEqual(["1. 62.5 kg × 9 reps · failure · RIR 0", "2. 60 kg × 7 reps · working"]);
    expect(api.getSession(id)!.exercises[0].setLogs[0]).toMatchObject({ setType: "failure", amount: 9, loadKg: 62.5, rir: 0 });
  });

  it("will not save an invalid edit, and cancelling keeps the Set Log as it was", async () => {
    const { api, id } = await detail();
    await press("Edit set 2 Bench Press");
    await fireEvent.changeText(screen.getByLabelText("Reps set 2 Bench Press"), "0");
    expect(screen.getByText("reps must be a whole number from 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save set 2 Bench Press" })).toBeDisabled();
    await press("Cancel set 2 Bench Press");
    expect(screen.getByText("2. 60 kg × 7 reps · working")).toBeTruthy();
    expect(api.getSession(id)!.exercises[0].setLogs[1].amount).toBe(7);
  });

  it("deletes a Set Log", async () => {
    const { api, id } = await detail();
    await press("Delete set 1 Bench Press");
    expect(setLogTexts()).toEqual(["1. 60 kg × 7 reps · working"]);
    expect(api.getSession(id)!.exercises[0].setLogs).toHaveLength(1);
  });

  it("deletes the whole Session only after asking, and Next Up moves back", async () => {
    const { api, id, upper, lower } = await detail();
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(lower.id);
    await press("Delete Session");
    expect(screen.getByText("Delete Upper A and its 2 Set Logs? This cannot be undone.")).toBeTruthy();
    await press("Keep Upper A");
    expect(api.getSession(id)).not.toBeNull();

    await press("Delete Session");
    await press("Delete Session Upper A");
    expect(api.getSession(id)).toBeNull();
    // Back on the History list, which no longer shows it.
    expect(screen).toHavePathname("/history");
    expect(screen.getByText("No Sessions yet.")).toBeTruthy();
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(upper.id);
  });

  it("says so for a Session that does not exist", async () => {
    const { api } = setup();
    await openAt(api, "/history/missing");
    expect(screen.getByText("Session not found.")).toBeTruthy();
  });
});
