import { Stack } from "expo-router";
import { measured } from "../src/domain/set-prescription";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import HomeScreen from "../app/index";
import EditProgramRoute from "../app/programs/[id]";
import AddSessionExerciseRoute from "../app/sessions/[id]/add-exercise";
import SessionRoute from "../app/sessions/[id]/index";
import SessionReportRoute from "../app/sessions/[id]/report";
import StartSessionRoute from "../app/sessions/start";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import type { ExerciseMetadata } from "../src/domain/exercise-metadata";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";

jest.setTimeout(60000);

/** An Exercise's editable metadata, as the edit screen sends it back. */
const metadataOf = (e: ReturnType<AppDataApi["getExercise"]> & object): ExerciseMetadata => ({
  name: e.name,
  movementPattern: e.movementPattern,
  primaryMuscles: e.primaryMuscles,
  secondaryMuscles: e.secondaryMuscles,
  equipment: e.equipment,
  requiredEquipment: e.requiredEquipment,
  loadType: e.loadType,
  unilateral: e.unilateral,
  notes: e.notes,
});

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
      "sessions/[id]/report": SessionReportRoute,
    },
    { initialUrl: url },
  );
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
/** The rendered texts of the elements with `testID`, in order, matched exactly. */
const expectTexts = (testID: string, texts: string[]) => {
  const elements = screen.queryAllByTestId(testID);
  expect(elements).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(elements[i]).toHaveTextContent(text);
};
const expectSetLogs = (texts: string[]) => expectTexts("set-log", texts);
const expectExerciseNames = (names: string[]) => expectTexts("session-exercise-name", names);

describe("Session screen", () => {
  it("logs a set mid-Session: load, reps, Set Type and RIR, saved the moment it is recorded", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.getByText("Upper A")).toBeTruthy();
    expectExerciseNames(["Bench Press", "Fly"]);
    expect(screen.getAllByText("3 × 6–15 reps · rest 2:30")).toHaveLength(2);

    await fireEvent.changeText(screen.getByLabelText("Load (kg) Bench Press"), "62.5");
    await fireEvent.changeText(screen.getByLabelText("Reps Bench Press"), "8");
    expect(screen.getByRole("radio", { name: "Working Bench Press" })).toBeChecked();
    await fireEvent.press(screen.getByRole("radio", { name: "Failure Bench Press" }));
    await fireEvent.press(screen.getByRole("radio", { name: "RIR 0 Bench Press" }));
    await press("Record set Bench Press");

    expectSetLogs(["1. 62.5 kg × 8 reps · failure · RIR 0"]);
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toMatchObject([
      { setType: "failure", measure: "reps", amount: 8, loadKg: 62.5, rir: 0 },
    ]);

    // The entry keeps its load, reps and RIR for the next set, and its Set Type goes back to Working; RIR is optional.
    expect(screen.getByRole("radio", { name: "Working Bench Press" })).toBeChecked();
    await fireEvent.press(screen.getByRole("radio", { name: "No RIR Bench Press" }));
    await press("Record set Bench Press");
    expectSetLogs(["1. 62.5 kg × 8 reps · failure · RIR 0", "2. 62.5 kg × 8 reps · working"]);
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
    expectSetLogs(["1. 45 lb × 12 reps · working"]);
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

  it.each(["Warm-up", "Drop", "Failure"])(
    "goes back to Working after recording a %s set, on a single Exercise and in a Superset",
    async (label) => {
      const { api, upper } = setup();
      const [, fly] = api.listExerciseSlots(upper.id);
      api.addExerciseSlot(upper.id, "Plank");
      const plank = api.listExerciseSlots(upper.id)[2];
      api.groupSuperset(upper.id, [fly.id, plank.id]);
      const session = api.startSession({ workoutTemplateId: upper.id });
      await openAt(api, `/sessions/${session.id}`);
      const setType = label.toLowerCase();
      const entries: [string, string | null, string, string][] = [
        ["Bench Press", "Load (kg) Bench Press", "Reps Bench Press", `60 kg × 8 reps`],
        ["Fly", "Load (kg) Fly", "Reps Fly", `12.5 kg × 8 reps`],
        ["Plank", null, "Seconds Plank", `8 s`],
      ];
      for (const [name, loadField, amountField] of entries) {
        if (loadField) await fireEvent.changeText(screen.getByLabelText(loadField), name === "Fly" ? "12.5" : "60");
        await fireEvent.changeText(screen.getByLabelText(amountField), "8");
        await fireEvent.press(screen.getByRole("radio", { name: `${label} ${name}` }));
        await press(`Record set ${name}`);
        expect(screen.getByRole("radio", { name: `Working ${name}` })).toBeChecked();
        // A second set in a row is out of a Superset's round, so the Exercise is chosen for it.
        await fireEvent.press(screen.getByRole("radio", { name: `Log next ${name}` }));
        await press(`Record set ${name}`);
      }
      expect(screen.getByTestId("superset")).toHaveAccessibleName("Superset Fly + Plank");
      expectSetLogs(entries.flatMap(([, , , set]) => [`1. ${set} · ${setType}`, `2. ${set} · working`]));
      expect(api.getSession(session.id)?.exercises.map((e) => e.setLogs.map((l) => l.setType))).toEqual([
        [setType, "working"],
        [setType, "working"],
        [setType, "working"],
      ]);
    },
  );

  it.each(["kg", "lb"] as const)("will not record an external-weight set without a load, in %s, whatever the Set Type", async (unit) => {
    const { api, upper } = setup(unit);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(screen.getByLabelText("Reps Bench Press"), "8");
    for (const label of ["Warm-up", "Working", "Drop", "Failure"]) {
      await fireEvent.press(screen.getByRole("radio", { name: `${label} Bench Press` }));
      expect(screen.getByText("load is required")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Record set Bench Press" })).toBeDisabled();
    }
    // An explicit zero is a load.
    await fireEvent.changeText(screen.getByLabelText(`Load (${unit}) Bench Press`), "0");
    expect(screen.queryByText("load is required")).toBeNull();
    await press("Record set Bench Press");
    expectSetLogs([`1. 0 ${unit} × 8 reps · failure`]);
  });

  it("needs a load for an external-weight Exercise added freestyle, not for a time-held one", async () => {
    const { api } = setup();
    const session = api.startSession();
    api.addSessionExercise(session.id, "Fly");
    api.addSessionExercise(session.id, "Plank");
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(screen.getByLabelText("Reps Fly"), "10");
    expect(screen.getByRole("button", { name: "Record set Fly" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Seconds Plank"), "30");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) Plank"), "");
    expect(screen.getByRole("button", { name: "Record set Plank" })).toBeEnabled();
    expect(screen.getAllByText("load is required")).toHaveLength(1);
  });

  it("treats a load of only spaces as no load", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(screen.getByLabelText("Load (kg) Bench Press"), "   ");
    await fireEvent.changeText(screen.getByLabelText("Reps Bench Press"), "8");
    expect(screen.getByText("load is required")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Record set Bench Press" })).toBeDisabled();
  });

  it("records bodyweight and assisted sets without added load or assistance", async () => {
    const api = createAppDataApi(openTestDatabase(), [exercise("Pull-up", "bodyweight"), exercise("Assisted Dip", "assisted")]);
    api.setWeightUnit("kg");
    const session = api.startSession();
    api.addSessionExercise(session.id, "Pull-up");
    api.addSessionExercise(session.id, "Assisted_Dip");
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(screen.getByLabelText("Reps Pull-up"), "6");
    await fireEvent.changeText(screen.getByLabelText("Reps Assisted Dip"), "9");
    expect(screen.queryByText("load is required")).toBeNull();
    await fireEvent.press(screen.getByRole("radio", { name: "Log next Pull-up" }));
    await press("Record set Pull-up");
    await fireEvent.press(screen.getByRole("radio", { name: "Log next Assisted Dip" }));
    await press("Record set Assisted Dip");
    expectSetLogs(["1. 6 reps · working", "1. 9 reps · working"]);
    expect(api.getSession(session.id)?.exercises.map((e) => e.setLogs[0].loadKg)).toEqual([null, null]);
  });

  it("logs time-held Exercises in seconds", async () => {
    const { api, lower } = setup();
    const session = api.startSession({ workoutTemplateId: lower.id });
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(screen.getByLabelText("Seconds Plank"), "45");
    await press("Record set Plank");
    expectSetLogs(["1. 45 s · working"]);
    expect(api.getSession(session.id)?.exercises[0].setLogs).toMatchObject([{ measure: "seconds", amount: 45, loadKg: null }]);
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
    expectSetLogs(["1. 60 kg × 10 reps · working", "2. 60 kg × 10 reps · working"]);
    await press("Finish Session");
    // Finishing opens the Session Report; Done goes back to Home, where Next Up has advanced.
    expect(screen).toHavePathname(`/sessions/${api.listSessions()[0].id}/report`);
    await press("Done");
    expect(screen).toHavePathname("/");
    expect(screen.getByTestId("next-up")).toHaveTextContent("Lower A");
    expect(api.getUnfinishedSession()).toBeNull();
  });

  it("starts any Workout Template from its Program", async () => {
    const { api, program, lower } = setup();
    await openAt(api, `/programs/${program.id}`);
    await press("More options Lower A");
    await press("Start Session Lower A");
    await press("Start Session");
    expect(screen.getByText("Lower A")).toBeTruthy();
    expectExerciseNames(["Plank"]);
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
    expectExerciseNames(["Plank"]);
    await fireEvent.changeText(screen.getByLabelText("Seconds Plank"), "60");
    await press("Record set Plank");
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toHaveLength(1);
  });

  it("offers the unfinished Session for resume on launch, or to discard it", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 9, loadKg: kg(60), rir: 1 });
    await openAt(api);
    expect(screen.getByText("Unfinished Session")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start Upper A" })).toBeNull();
    await press("Resume Upper A");
    expect(screen).toHavePathname(`/sessions/${session.id}`);
    expectSetLogs(["1. 60 kg × 9 reps · working · RIR 1"]);
  });

  it.each([
    ["Next Up", "Upper A", (api: AppDataApi, ids: { upper: string; lower: string }) => api.startSession({ workoutTemplateId: ids.upper })],
    [
      "another Workout Template",
      "Lower A",
      (api: AppDataApi, ids: { upper: string; lower: string }) => api.startSession({ workoutTemplateId: ids.lower }),
    ],
    [
      "freestyle",
      "Freestyle",
      (api: AppDataApi) => {
        const session = api.startSession();
        api.addSessionExercise(session.id, "Plank");
        return api.getSession(session.id)!;
      },
    ],
  ])("asks before discarding a Session started from %s; keeping it keeps its Set Logs for resume", async (_route, title, start) => {
    const { api, upper, lower } = setup();
    const session = start(api, { upper: upper.id, lower: lower.id });
    const first = session.exercises[0];
    api.recordSetLog(first.id, {
      setType: "working",
      ...measured(first.measure, { amount: 30 }),

      loadKg: first.loadType === "external" ? kg(20) : null,
      rir: null,
    });
    await openAt(api);
    await press(`Discard ${title}`);
    expect(screen.getByText(`Discard ${title} and its 1 Set Log? This cannot be undone.`)).toBeTruthy();
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toHaveLength(1);
    await press(`Keep ${title}`);
    expect(screen.queryByText(/This cannot be undone/)).toBeNull();
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toHaveLength(1);
    await press(`Resume ${title}`);
    expect(screen).toHavePathname(`/sessions/${session.id}`);
    expect(screen.getAllByTestId("set-log")).toHaveLength(1);
  });

  it("asks before discarding even a Session with no Set Logs yet", async () => {
    const { api } = setup();
    api.startSession();
    await openAt(api);
    await press("Discard Freestyle");
    expect(screen.getByText("Discard Freestyle and its 0 Set Logs? This cannot be undone.")).toBeTruthy();
    expect(api.getUnfinishedSession()).not.toBeNull();
    await press("Discard Session Freestyle");
    expect(api.getUnfinishedSession()).toBeNull();
    expect(screen.getByRole("button", { name: "Start freestyle" })).toBeTruthy();
  });

  it("discards the unfinished Session from Home once confirmed", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
    await openAt(api);
    await press("Discard Upper A");
    expect(screen.getByText("Discard Upper A and its 2 Set Logs? This cannot be undone.")).toBeTruthy();
    await press("Discard Session Upper A");
    expect(screen.queryByText("Unfinished Session")).toBeNull();
    expect(api.getUnfinishedSession()).toBeNull();
    expect(api.getSession(session.id)).toBeNull();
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

describe("previous performance and Progression Suggestions", () => {
  /** A finished Session of Upper A, a day before, with Bench Press `sets` as [reps, kg, RIR]. */
  const finishedBefore = (api: AppDataApi, templateId: string, sets: [number, number, number?][], plankSeconds?: number) => {
    const spy = jest.spyOn(Date, "now").mockReturnValue(new Date(2026, 0, 1).getTime());
    const session = api.startSession({ workoutTemplateId: templateId });
    for (const [amount, loadKg, rir] of sets) {
      api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount, loadKg: kg(loadKg), rir: rir ?? null });
    }
    const plank = session.exercises.find((e) => e.exerciseId === "Plank");
    if (plankSeconds && plank)
      api.recordSetLog(plank.id, { setType: "working", measure: "seconds", amount: plankSeconds, loadKg: null, rir: null });
    api.finishSession(session.id);
    spy.mockReturnValue(new Date(2026, 0, 3).getTime());
    return () => spy.mockRestore();
  };

  it("shows the last Session's Hard Sets beside each set and pre-fills the Progression Suggestion", async () => {
    const { api, upper } = setup();
    const restore = finishedBefore(api, upper.id, [
      [15, 20, 2],
      [15, 20],
      [14, 20],
    ]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    restore();
    await openAt(api, `/sessions/${session.id}`);
    // Only Bench Press has history; its first set is up next.
    expectTexts("previous-set", ["Previous: 20 kg × 15 reps · RIR 2"]);
    // Not every Hard Set reached the top (15), so the load stays and the reps go one above the fewest managed.
    expect(screen.getByLabelText("Load (kg) Bench Press")).toHaveDisplayValue("20");
    expect(screen.getByLabelText("Reps Bench Press")).toHaveDisplayValue("15");
    expect(screen.getByLabelText("Load (kg) Fly")).toHaveDisplayValue("");
  });

  it("lines each recorded set up with the previous Hard Set of the same position, warm-ups aside", async () => {
    const { api, upper } = setup();
    const restore = finishedBefore(api, upper.id, [
      [15, 20],
      [12, 22],
    ]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    restore();
    api.recordSetLog(session.exercises[0].id, { setType: "warm-up", measure: "reps", amount: 10, loadKg: kg(10), rir: null });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 15, loadKg: kg(20), rir: null });
    await openAt(api, `/sessions/${session.id}`);
    expectTexts("previous-set", ["Previous: 20 kg × 15 reps", "Previous: 22 kg × 12 reps"]);
    expect(screen.getAllByTestId("set-log")).toHaveLength(2);
  });

  it("records the pre-filled suggestion in one tap", async () => {
    const { api, upper } = setup();
    // Dumbbells in 2 kg steps: every Hard Set at the top (15 reps) goes up one step, to the bottom of the range.
    const restore = finishedBefore(api, upper.id, [
      [15, 20],
      [15, 20],
    ]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    restore();
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.getByLabelText("Load (kg) Bench Press")).toHaveDisplayValue("22");
    expect(screen.getByLabelText("Reps Bench Press")).toHaveDisplayValue("6");
    await press("Record set Bench Press");
    expectSetLogs(["1. 22 kg × 6 reps · working"]);
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toMatchObject([{ setType: "working", amount: 6, loadKg: 22, rir: null }]);
  });

  it("converts the suggestion to lb for display only: one tap still records the kg it came from", async () => {
    const { api, upper } = setup("lb");
    const restore = finishedBefore(api, upper.id, [
      [15, 20],
      [15, 20],
    ]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    restore();
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.getByLabelText("Load (lb) Bench Press")).toHaveDisplayValue("48.5");
    expectTexts("previous-set", ["Previous: 44.1 lb × 15 reps"]);
    await press("Record set Bench Press");
    expect(api.getUnfinishedSession()?.exercises[0].setLogs[0].loadKg).toBe(22);
    expectSetLogs(["1. 48.5 lb × 6 reps · working"]);
  });

  it("lets the pre-filled values be changed before recording, then pre-fills the next set from the suggestion again", async () => {
    const { api, upper } = setup();
    const restore = finishedBefore(api, upper.id, [[8, 20]]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    restore();
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.getByLabelText("Reps Bench Press")).toHaveDisplayValue("9");
    await fireEvent.changeText(screen.getByLabelText("Reps Bench Press"), "10");
    await press("Record set Bench Press");
    expect(screen.getByLabelText("Reps Bench Press")).toHaveDisplayValue("9");
    await press("Record set Bench Press");
    expectSetLogs(["1. 20 kg × 10 reps · working", "2. 20 kg × 9 reps · working"]);
  });

  describe("after a set is recorded, the next starts from the suggestion again", () => {
    // [Set Type label, what is edited]: every Set Type with an amount edit, a load edit and both.
    const SET_TYPE_LABELS = ["Warm-up", "Working", "Drop", "Failure"] as const;
    const EDITS = ["amount", "load", "both"] as const;
    const SET_TYPE_BY_LABEL = { "Warm-up": "warm-up", Working: "working", Drop: "drop", Failure: "failure" } as const;

    it.each(["kg", "lb"] as const)(
      "for reps, with the load in %s, after a warm-up, working, drop or failure set edited three ways",
      async (unit) => {
        const { api, upper } = setup(unit);
        const restore = finishedBefore(api, upper.id, [[8, 20]]);
        const session = api.startSession({ workoutTemplateId: upper.id });
        restore();
        await openAt(api, `/sessions/${session.id}`);
        // History 8 reps at 20 kg: 9 reps at 20 kg (44.1 lb) is suggested.
        const suggestedLoad = unit === "kg" ? "20" : "44.1";
        const editedLoad = unit === "kg" ? "7.5" : "16.5";
        let recorded = 0;
        for (const label of SET_TYPE_LABELS) {
          for (const edit of EDITS) {
            expect(screen.getByLabelText(`Load (${unit}) Bench Press`)).toHaveDisplayValue(suggestedLoad);
            expect(screen.getByLabelText("Reps Bench Press")).toHaveDisplayValue("9");
            expect(screen.getByRole("radio", { name: "Working Bench Press" })).toBeChecked();
            if (edit !== "load") await fireEvent.changeText(screen.getByLabelText("Reps Bench Press"), "3");
            if (edit !== "amount") await fireEvent.changeText(screen.getByLabelText(`Load (${unit}) Bench Press`), editedLoad);
            await fireEvent.press(screen.getByRole("radio", { name: `${label} Bench Press` }));
            await press("Record set Bench Press");
            recorded++;
            const logs = api.getUnfinishedSession()!.exercises[0].setLogs;
            expect(logs).toHaveLength(recorded);
            expect(logs[recorded - 1]).toMatchObject({ setType: SET_TYPE_BY_LABEL[label], amount: edit === "load" ? 9 : 3 });
            // An untouched load records the kg it was suggested in, exactly.
            const editedKg = unit === "kg" ? 7.5 : 16.5 / 2.2046226218;
            expect(logs[recorded - 1].loadKg).toBeCloseTo(edit === "amount" ? 20 : editedKg, 9);
          }
        }
        expect(screen.getByLabelText(`Load (${unit}) Bench Press`)).toHaveDisplayValue(suggestedLoad);
        expect(screen.getByLabelText("Reps Bench Press")).toHaveDisplayValue("9");
      },
    );

    it.each(["kg", "lb"] as const)("for seconds, with the load in %s, after each Set Type edited three ways", async (unit) => {
      const { api, upper } = setup(unit);
      api.addExerciseSlot(upper.id, "Plank");
      const restore = finishedBefore(api, upper.id, [], 40);
      const session = api.startSession({ workoutTemplateId: upper.id });
      restore();
      await openAt(api, `/sessions/${session.id}`);
      // History 40 s with no load: 45 s and no load is suggested.
      let recorded = 0;
      for (const label of SET_TYPE_LABELS) {
        for (const edit of EDITS) {
          expect(screen.getByLabelText("Seconds Plank")).toHaveDisplayValue("45");
          expect(screen.getByLabelText(`Load (${unit}) Plank`)).toHaveDisplayValue("");
          if (edit !== "load") await fireEvent.changeText(screen.getByLabelText("Seconds Plank"), "20");
          if (edit !== "amount") await fireEvent.changeText(screen.getByLabelText(`Load (${unit}) Plank`), "5");
          await fireEvent.press(screen.getByRole("radio", { name: `${label} Plank` }));
          await press("Record set Plank");
          recorded++;
          const plank = api.getUnfinishedSession()!.exercises.find((e) => e.exerciseId === "Plank")!;
          expect(plank.setLogs).toHaveLength(recorded);
          expect(plank.setLogs[recorded - 1]).toMatchObject({ setType: SET_TYPE_BY_LABEL[label], amount: edit === "load" ? 45 : 20 });
          expect(plank.setLogs[recorded - 1].loadKg === null).toBe(edit === "amount");
        }
      }
    });

    it("pre-fills the Working set that follows a recorded warm-up with the suggestion, not the warm-up's load and reps", async () => {
      const { api, upper } = setup();
      const restore = finishedBefore(api, upper.id, [[8, 20]]);
      const session = api.startSession({ workoutTemplateId: upper.id });
      restore();
      await openAt(api, `/sessions/${session.id}`);
      await fireEvent.changeText(screen.getByLabelText("Load (kg) Bench Press"), "10");
      await fireEvent.changeText(screen.getByLabelText("Reps Bench Press"), "12");
      await fireEvent.press(screen.getByRole("radio", { name: "Warm-up Bench Press" }));
      await press("Record set Bench Press");
      await press("Record set Bench Press");
      expectSetLogs(["1. 10 kg × 12 reps · warm-up", "2. 20 kg × 9 reps · working"]);
      expect(screen.getByLabelText("Load (kg) Bench Press")).toHaveDisplayValue("20");
    });

    it("keeps the entry for the next set when there is no suggestion to go back to", async () => {
      const { api, upper } = setup();
      const session = api.startSession({ workoutTemplateId: upper.id });
      await openAt(api, `/sessions/${session.id}`);
      await fireEvent.changeText(screen.getByLabelText("Load (kg) Bench Press"), "30");
      await fireEvent.changeText(screen.getByLabelText("Reps Bench Press"), "8");
      await press("Record set Bench Press");
      expect(screen.getByLabelText("Load (kg) Bench Press")).toHaveDisplayValue("30");
      expect(screen.getByLabelText("Reps Bench Press")).toHaveDisplayValue("8");
    });
  });

  it("shows the previous sets as they were recorded when the Exercise's Load Type has been corrected since", async () => {
    const { api, upper } = setup();
    const restore = finishedBefore(api, upper.id, [[8, 20]]);
    api.updateExercise("Bench_Press", { ...metadataOf(api.getExercise("Bench_Press")!), loadType: "assisted" });
    const session = api.startSession({ workoutTemplateId: upper.id });
    restore();
    await openAt(api, `/sessions/${session.id}`);
    // Recorded as an external load of 20 kg: the correction does not turn it into 20 kg of assistance.
    expectTexts("previous-set", ["Previous: 20 kg × 8 reps"]);
    // Its amounts and loads mean something else as assisted: nothing is suggested from them.
    expect(screen.getByLabelText("Reps Bench Press")).toHaveDisplayValue("");
    expect(screen.getByLabelText("Assistance (kg) Bench Press")).toHaveDisplayValue("");
  });

  it("pre-fills a time-held Exercise by seconds", async () => {
    const { api, upper } = setup();
    api.addExerciseSlot(upper.id, "Plank");
    const restore = finishedBefore(api, upper.id, [], 40);
    const session = api.startSession({ workoutTemplateId: upper.id });
    restore();
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.getByLabelText("Seconds Plank")).toHaveDisplayValue("45");
    expect(screen.getByLabelText("Load (kg) Plank")).toHaveDisplayValue("");
  });

  it("pre-fills an Exercise added mid-Session from its last Session", async () => {
    const { api, upper } = setup();
    api.addExerciseSlot(upper.id, "Plank");
    const restore = finishedBefore(api, upper.id, [[15, 20]], 40);
    const session = api.startSession();
    restore();
    api.addSessionExercise(session.id, "Plank");
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.getByLabelText("Seconds Plank")).toHaveDisplayValue("45");
    expectTexts("previous-set", ["Previous: 40 s"]);
  });
});
