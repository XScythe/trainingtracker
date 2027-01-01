import { Stack } from "expo-router";
import { measured } from "../src/domain/set-prescription";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import HomeScreen from "../app/(tabs)/(train)/index";
import EditProgramRoute from "../app/(tabs)/(train)/programs/[id]";
import AddSessionExerciseRoute from "../app/(tabs)/(train)/sessions/[id]/add-exercise";
import SessionReportRoute from "../app/(tabs)/(train)/sessions/[id]/report";
import StartSessionRoute from "../app/(tabs)/(train)/sessions/start";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import type { ExerciseMetadata } from "../src/domain/exercise-metadata";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";
import {
  chooseSet,
  chosen,
  expectNames,
  expectPlan,
  expectSetLogs,
  finishSession,
  nextCheck,
  nextField,
  nextSet,
  tapLog,
} from "./support/set-table";
import { showAllSets, WholePlanRoute } from "./support/whole-plan";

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
  await renderRouter(
    {
      _layout: Layout,
      index: HomeScreen,
      "programs/[id]": EditProgramRoute,
      "sessions/start": StartSessionRoute,
      "sessions/[id]/index": WholePlanRoute,
      "sessions/[id]/add-exercise": AddSessionExerciseRoute,
      "sessions/[id]/report": SessionReportRoute,
    },
    { initialUrl: url },
  );
  await showAllSets();
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
/** The rendered texts of the elements with `testID`, in order, matched exactly. */
const expectTexts = (testID: string, texts: string[]) => {
  const elements = screen.queryAllByTestId(testID);
  expect(elements).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(elements[i]).toHaveTextContent(text);
};
const expectExerciseNames = (names: string[]) => expectTexts("session-exercise-name", names);

const RIRS = [0, 1, 2, 3, 4, 5].map((rir) => `RIR ${rir}`);

describe("Session screen", () => {
  it("logs a set mid-Session: load, reps, Set Type and RIR, saved the moment it is recorded", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    expectExerciseNames(["Bench Press", "Fly"]);
    expectPlan("Bench Press", "3 × 6–15 reps · rest 2m 30s");
    expectPlan("Fly", "3 × 6–15 reps · rest 2m 30s");

    await fireEvent.changeText(nextField("Load (kg)", "Bench Press"), "62.5");
    await fireEvent.changeText(nextField("Reps", "Bench Press"), "8");
    expect(await chosen("Bench Press", "Working", ...RIRS)).toEqual(["Working"]);
    await chooseSet("Bench Press", "Failure", "RIR 0");
    await tapLog("Bench Press");

    expectSetLogs(["1. 62.5 kg × 8 reps · failure · no reps left"]);
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toMatchObject([
      { setType: "failure", measure: "reps", amount: 8, loadKg: 62.5, rir: 0 },
    ]);

    // The next row keeps the load and reps, and is a plain Working set with no RIR.
    expect(await chosen("Bench Press", "Working", ...RIRS)).toEqual(["Working"]);
    await tapLog("Bench Press");
    expectSetLogs(["1. 62.5 kg × 8 reps · failure · no reps left", "2. 62.5 kg × 8 reps · working"]);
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
    expectPlan("Bench Press", "3 × 6–15 reps");
    expectPlan("Fly", "3 × 6–15 reps · rest 2m 30s");
  });

  it("records loads entered in lb as kg", async () => {
    const { api, upper } = setup("lb");
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(nextField("Load (lb)", "Fly"), "45");
    await fireEvent.changeText(nextField("Reps", "Fly"), "12");
    await tapLog("Fly");
    expectSetLogs(["1. 45 lb × 12 reps · working"]);
    expect(api.getUnfinishedSession()?.exercises[1].setLogs[0].loadKg).toBeCloseTo(20.41, 2);
  });

  it("will not record a set without reps", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    expect(nextCheck("Bench Press")).toBeDisabled();
    await fireEvent.changeText(nextField("Reps", "Bench Press"), "0");
    expect(screen.getByText("reps must be a whole number from 1")).toBeTruthy();
    expect(nextCheck("Bench Press")).toBeDisabled();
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
        ["Bench Press", "Load (kg)", "Reps", `60 kg × 8 reps`],
        ["Fly", "Load (kg)", "Reps", `12.5 kg × 8 reps`],
        ["Plank", null, "Seconds", `8 s`],
      ];
      for (const [name, loadField, amountField] of entries) {
        const type = async () => {
          await nextSet(name);
          if (loadField) await fireEvent.changeText(nextField(loadField, name), name === "Fly" ? "12.5" : "60");
          await fireEvent.changeText(nextField(amountField, name), "8");
        };
        await type();
        await chooseSet(name, label);
        await tapLog(name);
        expect(await chosen(name, "Working")).toEqual(["Working"]);
        // Typed again: a warm-up is not what the next set starts from.
        await type();
        await tapLog(name);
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
    await fireEvent.changeText(nextField("Reps", "Bench Press"), "8");
    for (const label of ["Warm-up", "Working", "Drop", "Failure"]) {
      await chooseSet("Bench Press", label);
      expect(screen.getByText("load is required")).toBeTruthy();
      expect(nextCheck("Bench Press")).toBeDisabled();
    }
    // An explicit zero is a load.
    await fireEvent.changeText(nextField(`Load (${unit})`, "Bench Press"), "0");
    expect(screen.queryByText("load is required")).toBeNull();
    await tapLog("Bench Press");
    expectSetLogs([`1. 0 ${unit} × 8 reps · failure`]);
  });

  it("needs a load for an external-weight Exercise added freestyle, not for a time-held one", async () => {
    const { api } = setup();
    const session = api.startSession();
    api.addSessionExercise(session.id, "Fly");
    api.addSessionExercise(session.id, "Plank");
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(nextField("Reps", "Fly"), "10");
    expect(nextCheck("Fly")).toBeDisabled();
    await fireEvent.changeText(nextField("Seconds", "Plank"), "30");
    await fireEvent.changeText(nextField("Load (kg)", "Plank"), "");
    expect(nextCheck("Plank")).toBeEnabled();
    expect(screen.getAllByText("load is required")).toHaveLength(1);
  });

  it("treats a load of only spaces as no load", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(nextField("Load (kg)", "Bench Press"), "   ");
    await fireEvent.changeText(nextField("Reps", "Bench Press"), "8");
    expect(screen.getByText("load is required")).toBeTruthy();
    expect(nextCheck("Bench Press")).toBeDisabled();
  });

  it("records bodyweight and assisted sets without added load or assistance", async () => {
    const api = createAppDataApi(openTestDatabase(), [exercise("Pull-up", "bodyweight"), exercise("Assisted Dip", "assisted")]);
    api.setWeightUnit("kg");
    const session = api.startSession();
    api.addSessionExercise(session.id, "Pull-up");
    api.addSessionExercise(session.id, "Assisted_Dip");
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(nextField("Reps", "Pull-up"), "6");
    await fireEvent.changeText(nextField("Reps", "Assisted Dip"), "9");
    expect(screen.queryByText("load is required")).toBeNull();
    await tapLog("Pull-up");
    await tapLog("Assisted Dip");
    expectSetLogs(["1. 6 reps · working", "1. 9 reps · working"]);
    expect(api.getSession(session.id)?.exercises.map((e) => e.setLogs[0].loadKg)).toEqual([null, null]);
  });

  it("logs time-held Exercises in seconds", async () => {
    const { api, lower } = setup();
    const session = api.startSession({ workoutTemplateId: lower.id });
    await openAt(api, `/sessions/${session.id}`);
    await fireEvent.changeText(nextField("Seconds", "Plank"), "45");
    await tapLog("Plank");
    expectSetLogs(["1. 45 s · working"]);
    expect(api.getSession(session.id)?.exercises[0].setLogs).toMatchObject([{ measure: "seconds", amount: 45, loadKg: null }]);
  });
});

describe("starting, finishing and resuming", () => {
  it("starts Next Up from Train, records two sets, finishes, and Next Up advances", async () => {
    const { api } = setup();
    await openAt(api);
    expect(screen.getByTestId("next-up")).toHaveTextContent("Upper A");
    await press("Start Upper A");
    expectExerciseNames(["Bench Press", "Fly"]);
    await fireEvent.changeText(nextField("Load (kg)", "Bench Press"), "60");
    await fireEvent.changeText(nextField("Reps", "Bench Press"), "10");
    await tapLog("Bench Press");
    await tapLog("Bench Press");
    expectSetLogs(["1. 60 kg × 10 reps · working", "2. 60 kg × 10 reps · working"]);
    await finishSession();
    // Finishing opens the Session Report; Done goes back to Train, where Next Up has advanced.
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
    expect(screen.getByText("No Exercises yet.")).toBeTruthy();
    await press("Add Exercise");
    await press("Add Plank");
    expectExerciseNames(["Plank"]);
    await fireEvent.changeText(nextField("Seconds", "Plank"), "60");
    await tapLog("Plank");
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toHaveLength(1);
  });

  it("offers to continue the unfinished Session on launch, or to discard it", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 9, loadKg: kg(60), rir: 1 });
    await openAt(api);
    expect(screen.getByText("Unfinished Session")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start Upper A" })).toBeNull();
    await press("Continue Upper A");
    expect(screen).toHavePathname(`/sessions/${session.id}`);
    expectSetLogs(["1. 60 kg × 9 reps · working · 1 rep left"]);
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
  ])("asks before discarding a Session started from %s; keeping it keeps its Set Logs to continue", async (_route, title, start) => {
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
    expect(screen.getByText("This also deletes its 1 Set Log. This cannot be undone.")).toBeTruthy();
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toHaveLength(1);
    await press(`Keep ${title}`);
    expect(screen.queryByText(/This cannot be undone/)).toBeNull();
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toHaveLength(1);
    await press(`Continue ${title}`);
    expect(screen).toHavePathname(`/sessions/${session.id}`);
    expect(screen.getAllByTestId("set-log")).toHaveLength(1);
  });

  it("asks before discarding even a Session with no Set Logs yet", async () => {
    const { api } = setup();
    api.startSession();
    await openAt(api);
    await press("Discard Freestyle");
    expect(screen.getByText("This cannot be undone.")).toBeTruthy();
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
    expect(screen.getByText("This also deletes its 2 Set Logs. This cannot be undone.")).toBeTruthy();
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
    await press("Continue Freestyle");
    expect(screen).toHavePathname(`/sessions/${session.id}`);
  });
});

describe("previous performance and prefills", () => {
  /** A finished Session of Upper A, a day before, with Bench Press `sets` as [reps, kg, RIR]. */
  const finishedBefore = (api: AppDataApi, templateId: string, sets: [number, number, number?][], plankSeconds?: number | number[]) => {
    const spy = jest.spyOn(Date, "now").mockReturnValue(new Date(2026, 0, 1).getTime());
    const session = api.startSession({ workoutTemplateId: templateId });
    for (const [amount, loadKg, rir] of sets) {
      api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount, loadKg: kg(loadKg), rir: rir ?? null });
    }
    const plank = session.exercises.find((e) => e.exerciseId === "Plank");
    for (const amount of plank ? [plankSeconds ?? []].flat() : [])
      api.recordSetLog(plank!.id, { setType: "working", measure: "seconds", amount, loadKg: null, rir: null });
    api.finishSession(session.id);
    spy.mockReturnValue(new Date(2026, 0, 3).getTime());
    return () => spy.mockRestore();
  };

  it("shows the last Session's Hard Sets beside each set and pre-fills each with its own", async () => {
    const { api, upper } = setup();
    const restore = finishedBefore(api, upper.id, [
      [15, 20, 2],
      [15, 20],
      [14, 20],
    ]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    restore();
    await openAt(api, `/sessions/${session.id}`);
    // Only Bench Press has history; each of its rows has the set of the same position beside it.
    expectNames("previous-set", [
      "Previous set 1 Bench Press: 20 kg × 15 reps · 2 reps left",
      "Previous set 2 Bench Press: 20 kg × 15 reps",
      "Previous set 3 Bench Press: 20 kg × 14 reps",
    ]);
    // The same load and reps as last time, each set its own.
    expect(nextField("Load (kg)", "Bench Press")).toHaveDisplayValue("20");
    expect(nextField("Reps", "Bench Press")).toHaveDisplayValue("15");
    expect(screen.getByLabelText("Reps set 3 Bench Press")).toHaveDisplayValue("14");
    expect(nextField("Load (kg)", "Fly")).toHaveDisplayValue("");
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
    // The warm-up in set 1 has none.
    expectNames("previous-set", [
      "Previous set 2 Bench Press: 20 kg × 15 reps, now the same",
      "Previous set 3 Bench Press: 22 kg × 12 reps",
    ]);
    expect(screen.getAllByTestId("set-log")).toHaveLength(2);
  });

  it("fills the same load and reps again after every set reached the top of the range, and records them in one tap", async () => {
    const { api, upper } = setup();
    // 15 reps is the top of the range: nothing goes up by itself.
    const restore = finishedBefore(api, upper.id, [
      [15, 20],
      [15, 20],
    ]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    restore();
    await openAt(api, `/sessions/${session.id}`);
    expect(nextField("Load (kg)", "Bench Press")).toHaveDisplayValue("20");
    expect(nextField("Reps", "Bench Press")).toHaveDisplayValue("15");
    await tapLog("Bench Press");
    expectSetLogs(["1. 20 kg × 15 reps · working"]);
    expect(api.getUnfinishedSession()?.exercises[0].setLogs).toMatchObject([{ setType: "working", amount: 15, loadKg: 20, rir: null }]);
  });

  it("converts last time's load to lb for display only: one tap still records the kg it came from", async () => {
    const { api, upper } = setup("lb");
    const restore = finishedBefore(api, upper.id, [
      [15, 20],
      [15, 20],
    ]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    restore();
    await openAt(api, `/sessions/${session.id}`);
    expect(nextField("Load (lb)", "Bench Press")).toHaveDisplayValue("44.1");
    expectNames("previous-set", ["Previous set 1 Bench Press: 44.1 lb × 15 reps", "Previous set 2 Bench Press: 44.1 lb × 15 reps"]);
    await tapLog("Bench Press");
    expect(api.getUnfinishedSession()?.exercises[0].setLogs[0].loadKg).toBe(20);
    expectSetLogs(["1. 44.1 lb × 15 reps · working"]);
  });

  it("lets the pre-filled values be changed before recording, then pre-fills the next set from last time's at its position", async () => {
    const { api, upper } = setup();
    const restore = finishedBefore(api, upper.id, [
      [8, 20],
      [7, 20],
    ]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    restore();
    await openAt(api, `/sessions/${session.id}`);
    expect(nextField("Reps", "Bench Press")).toHaveDisplayValue("8");
    await fireEvent.changeText(nextField("Reps", "Bench Press"), "10");
    await tapLog("Bench Press");
    expect(nextField("Reps", "Bench Press")).toHaveDisplayValue("7");
    await tapLog("Bench Press");
    expectSetLogs(["1. 20 kg × 10 reps · working", "2. 20 kg × 7 reps · working"]);
  });

  describe("after a set is recorded, the next starts from last time's again, with a load changed in a full set", () => {
    // [Set Type label, what is edited]: every Set Type with an amount edit, a load edit and both.
    const SET_TYPE_LABELS = ["Warm-up", "Working", "Drop", "Failure"] as const;
    const EDITS = ["amount", "load", "both"] as const;
    /** A warm-up and a drop set are lighter by what they are, so only these say what the sets after them are done with. */
    const isFull = (label: (typeof SET_TYPE_LABELS)[number]) => label === "Working" || label === "Failure";
    const SET_TYPE_BY_LABEL = { "Warm-up": "warm-up", Working: "working", Drop: "drop", Failure: "failure" } as const;

    it.each(["kg", "lb"] as const)(
      "for reps, with the load in %s, after a warm-up, working, drop or failure set edited three ways",
      async (unit) => {
        const { api, upper } = setup(unit);
        // A set of last time for every one logged here, and one more.
        const restore = finishedBefore(
          api,
          upper.id,
          Array.from({ length: 13 }, (): [number, number] => [8, 20]),
        );
        const session = api.startSession({ workoutTemplateId: upper.id });
        restore();
        await openAt(api, `/sessions/${session.id}`);
        // History 8 reps at 20 kg (44.1 lb) in every set.
        const lastLoad = unit === "kg" ? "20" : "44.1";
        const editedLoad = unit === "kg" ? "7.5" : "16.5";
        // A warm-up takes no position among last time's sets: it starts from the Hard Set logged before it.
        await tapLog("Bench Press");
        let recorded = 1;
        let changed = false;
        for (const label of SET_TYPE_LABELS) {
          for (const edit of EDITS) {
            expect(await chosen("Bench Press", "Working")).toEqual(["Working"]);
            expect(nextField(`Load (${unit})`, "Bench Press")).toHaveDisplayValue(changed ? editedLoad : lastLoad);
            expect(nextField("Reps", "Bench Press")).toHaveDisplayValue("8");
            if (edit !== "load") await fireEvent.changeText(nextField("Reps", "Bench Press"), "3");
            if (edit !== "amount") await fireEvent.changeText(nextField(`Load (${unit})`, "Bench Press"), editedLoad);
            await chooseSet("Bench Press", label);
            await tapLog("Bench Press");
            recorded++;
            const logs = api.getUnfinishedSession()!.exercises[0].setLogs;
            expect(logs).toHaveLength(recorded);
            expect(logs[recorded - 1]).toMatchObject({ setType: SET_TYPE_BY_LABEL[label], amount: edit === "load" ? 8 : 3 });
            // An untouched load records the kg it was filled from, exactly.
            const editedKg = unit === "kg" ? 7.5 : 16.5 / 2.2046226218;
            expect(logs[recorded - 1].loadKg).toBeCloseTo(edit === "amount" && !changed ? 20 : editedKg, 9);
            if (edit !== "amount" && isFull(label)) changed = true;
          }
        }
        await nextSet("Bench Press");
        expect(nextField(`Load (${unit})`, "Bench Press")).toHaveDisplayValue(editedLoad);
        expect(nextField("Reps", "Bench Press")).toHaveDisplayValue("8");
      },
    );

    it.each(["kg", "lb"] as const)("for seconds, with the load in %s, after each Set Type edited three ways", async (unit) => {
      const { api, upper } = setup(unit);
      api.addExerciseSlot(upper.id, "Plank");
      const restore = finishedBefore(api, upper.id, [], Array(13).fill(40));
      const session = api.startSession({ workoutTemplateId: upper.id });
      restore();
      await openAt(api, `/sessions/${session.id}`);
      // History 40 s with no load in every set.
      await tapLog("Plank");
      let recorded = 1;
      let changed = false;
      for (const label of SET_TYPE_LABELS) {
        for (const edit of EDITS) {
          await nextSet("Plank");
          expect(nextField("Seconds", "Plank")).toHaveDisplayValue("40");
          expect(nextField(`Load (${unit})`, "Plank")).toHaveDisplayValue(changed ? "5" : "");
          if (edit !== "load") await fireEvent.changeText(nextField("Seconds", "Plank"), "20");
          if (edit !== "amount") await fireEvent.changeText(nextField(`Load (${unit})`, "Plank"), "5");
          await chooseSet("Plank", label);
          await tapLog("Plank");
          recorded++;
          const plank = api.getUnfinishedSession()!.exercises.find((e) => e.exerciseId === "Plank")!;
          expect(plank.setLogs).toHaveLength(recorded);
          expect(plank.setLogs[recorded - 1]).toMatchObject({ setType: SET_TYPE_BY_LABEL[label], amount: edit === "load" ? 40 : 20 });
          expect(plank.setLogs[recorded - 1].loadKg === null).toBe(edit === "amount" && !changed);
          if (edit !== "amount" && isFull(label)) changed = true;
        }
      }
    });

    it("pre-fills the Working set that follows a recorded warm-up with the set just logged, not the warm-up's load and reps", async () => {
      const { api, upper } = setup();
      const restore = finishedBefore(api, upper.id, [[8, 20]]);
      const session = api.startSession({ workoutTemplateId: upper.id });
      restore();
      await openAt(api, `/sessions/${session.id}`);
      await fireEvent.changeText(nextField("Load (kg)", "Bench Press"), "10");
      await fireEvent.changeText(nextField("Reps", "Bench Press"), "12");
      await chooseSet("Bench Press", "Warm-up");
      await tapLog("Bench Press");
      await tapLog("Bench Press");
      expectSetLogs(["1. 10 kg × 12 reps · warm-up", "2. 20 kg × 8 reps · working"]);
      expect(nextField("Load (kg)", "Bench Press")).toHaveDisplayValue("20");
    });

    it("keeps the entry for the next set when there is no history", async () => {
      const { api, upper } = setup();
      const session = api.startSession({ workoutTemplateId: upper.id });
      await openAt(api, `/sessions/${session.id}`);
      await fireEvent.changeText(nextField("Load (kg)", "Bench Press"), "30");
      await fireEvent.changeText(nextField("Reps", "Bench Press"), "8");
      await tapLog("Bench Press");
      expect(nextField("Load (kg)", "Bench Press")).toHaveDisplayValue("30");
      expect(nextField("Reps", "Bench Press")).toHaveDisplayValue("8");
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
    expectNames("previous-set", ["Previous set 1 Bench Press: 20 kg × 8 reps"]);
    // Its amounts and loads mean something else as assisted: nothing is filled from them.
    expect(nextField("Reps", "Bench Press")).toHaveDisplayValue("");
    expect(nextField("Assistance (kg)", "Bench Press")).toHaveDisplayValue("");
  });

  it("pre-fills a time-held Exercise by seconds", async () => {
    const { api, upper } = setup();
    api.addExerciseSlot(upper.id, "Plank");
    const restore = finishedBefore(api, upper.id, [], 40);
    const session = api.startSession({ workoutTemplateId: upper.id });
    restore();
    await openAt(api, `/sessions/${session.id}`);
    expect(nextField("Seconds", "Plank")).toHaveDisplayValue("40");
    expect(nextField("Load (kg)", "Plank")).toHaveDisplayValue("");
  });

  it("pre-fills an Exercise added mid-Session from its last Session", async () => {
    const { api, upper } = setup();
    api.addExerciseSlot(upper.id, "Plank");
    const restore = finishedBefore(api, upper.id, [[15, 20]], 40);
    const session = api.startSession();
    restore();
    api.addSessionExercise(session.id, "Plank");
    await openAt(api, `/sessions/${session.id}`);
    expect(nextField("Seconds", "Plank")).toHaveDisplayValue("40");
    expectNames("previous-set", ["Previous set 1 Plank: 40 s"]);
  });
});

describe("a set still to log starts from last time's set at its position", () => {
  type Done = { amount: number; loadKg?: number | null; rir?: number; side?: "left" | "right"; setType?: "warm-up" | "drop" };

  /** A Session of Upper A with `exerciseId` as its third Exercise, a day after one in which it did `sets`, opened at its whole plan. */
  const after = async (api: AppDataApi, templateId: string, sets: Done[], { exerciseId = "Bench_Press", measure = "reps" } = {}) => {
    const spy = jest.spyOn(Date, "now").mockReturnValue(new Date(2026, 0, 1).getTime());
    const before = api.startSession({ workoutTemplateId: templateId });
    const { id } = before.exercises.find((e) => e.exerciseId === exerciseId)!;
    for (const { amount, loadKg = 60, rir = null, side, setType = "working" } of sets) {
      api.recordSetLog(id, {
        setType,
        ...measured(measure as "reps", { amount }),
        loadKg: loadKg === null ? null : kg(loadKg),
        rir,
        ...(side && { side }),
      });
    }
    api.finishSession(before.id);
    spy.mockReturnValue(new Date(2026, 0, 3).getTime());
    const session = api.startSession({ workoutTemplateId: templateId });
    spy.mockRestore();
    await openAt(api, `/sessions/${session.id}`);
    return session;
  };

  const shown = (label: string) => screen.getByLabelText(label).props.value as string;
  /** "load × amount" of each row of the Exercise still to log, as its fields read. */
  const rows = (name: string, count: number, amount = "Reps", load = "Load (kg)") =>
    Array.from({ length: count }, (_, i) => `${shown(`${load} set ${i + 1} ${name}`)} × ${shown(`${amount} set ${i + 1} ${name}`)}`);
  const tap = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
  const fill = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

  it.each([undefined, 0, 1, 2, 3, 4, 5])("fills 10, 9, 8 at 60 kg as it was, with %s RIR recorded", async (rir) => {
    const { api, upper } = setup();
    await after(
      api,
      upper.id,
      [10, 9, 8].map((amount) => ({ amount, ...(rir !== undefined && { rir }) })),
    );
    expect(rows("Bench Press", 3)).toEqual(["60 × 10", "60 × 9", "60 × 8"]);
  });

  it("fills the same load and reps again when every set was at the top of the range", async () => {
    const { api, upper } = setup();
    await after(api, upper.id, [{ amount: 15 }, { amount: 15, rir: 5 }, { amount: 15 }]);
    expect(rows("Bench Press", 3)).toEqual(["60 × 15", "60 × 15", "60 × 15"]);
  });

  it("starts a fourth set, after three last time, from the third as just logged", async () => {
    const { api, upper } = setup();
    await after(api, upper.id, [{ amount: 10 }, { amount: 9 }, { amount: 8 }]);
    await tap("Log set 1 Bench Press");
    await tap("Log set 2 Bench Press");
    await fill("Load (kg) set 3 Bench Press", "62.5");
    await fill("Reps set 3 Bench Press", "7");
    await tap("Log set 3 Bench Press");
    await tap("Add set Bench Press");
    expect(shown("Load (kg) set 4 Bench Press")).toBe("62.5");
    expect(shown("Reps set 4 Bench Press")).toBe("7");
  });

  it("starts it from the set just logged, not from a load changed earlier", async () => {
    const { api, upper } = setup();
    await after(api, upper.id, [
      { amount: 8, loadKg: 60 },
      { amount: 8, loadKg: 50 },
    ]);
    await fill("Load (kg) set 1 Bench Press", "65");
    await tap("Log set 1 Bench Press");
    await fill("Load (kg) set 2 Bench Press", "60");
    await tap("Log set 2 Bench Press");
    expect(shown("Load (kg) set 3 Bench Press")).toBe("60");
  });

  it("carries a changed load to the later sets that had the same one", async () => {
    const { api, upper } = setup();
    await after(api, upper.id, [
      { amount: 10, loadKg: 60 },
      { amount: 9, loadKg: 60 },
      { amount: 8, loadKg: 50 },
    ]);
    await fill("Load (kg) set 1 Bench Press", "62.5");
    await tap("Log set 1 Bench Press");
    expect(shown("Load (kg) set 2 Bench Press")).toBe("62.5");
    expect(shown("Load (kg) set 3 Bench Press")).toBe("50");
  });

  /** Bench Press made unilateral, with `sets` done last time. */
  const oneSided = async (sets: Done[]) => {
    const { api, upper } = setup();
    api.updateExercise("Bench_Press", { ...metadataOf(api.getExercise("Bench_Press")!), unilateral: true });
    await after(api, upper.id, sets);
  };

  it("fills each side of a unilateral Exercise from that side, also when one was done first and whole", async () => {
    await oneSided([
      ...[10, 9, 8].map((amount) => ({ amount, loadKg: 20, side: "left" as const })),
      ...[7, 6, 5].map((amount) => ({ amount, loadKg: 18, side: "right" as const })),
    ]);
    expect(rows("Bench Press", 6)).toEqual(["20 × 10", "18 × 7", "20 × 9", "18 × 6", "20 × 8", "18 × 5"]);
    expectNames(
      "previous-set",
      [
        "20 kg × 10 reps · left",
        "18 kg × 7 reps · right",
        "20 kg × 9 reps · left",
        "18 kg × 6 reps · right",
        "20 kg × 8 reps · left",
        "18 kg × 5 reps · right",
      ].map((set, i) => `Previous set ${i + 1} Bench Press: ${set}`),
    );
  });

  it("fills both sides from sets recorded before sides were", async () => {
    const { api, upper } = setup();
    const spy = jest.spyOn(Date, "now").mockReturnValue(new Date(2026, 0, 1).getTime());
    const before = api.startSession({ workoutTemplateId: upper.id });
    for (const amount of [10, 9, 8]) {
      api.recordSetLog(before.exercises[0].id, { setType: "working", measure: "reps", amount, loadKg: kg(20), rir: null });
    }
    api.finishSession(before.id);
    api.updateExercise("Bench_Press", { ...metadataOf(api.getExercise("Bench_Press")!), unilateral: true });
    spy.mockReturnValue(new Date(2026, 0, 3).getTime());
    const session = api.startSession({ workoutTemplateId: upper.id });
    spy.mockRestore();
    await openAt(api, `/sessions/${session.id}`);
    expect(rows("Bench Press", 6)).toEqual(["20 × 10", "20 × 10", "20 × 9", "20 × 9", "20 × 8", "20 × 8"]);
  });

  it("leaves a side with no set last time to the set just logged", async () => {
    await oneSided([{ amount: 10, loadKg: 20, side: "left" }]);
    expect(shown("Reps set 2 Bench Press")).toBe("");
    await tap("Log set 1 Bench Press");
    expect(shown("Load (kg) set 2 Bench Press")).toBe("20");
    expect(shown("Reps set 2 Bench Press")).toBe("10");
  });

  /** Last time's `count` Hard Sets at 60 kg on `side` alone, of a unilateral Exercise. */
  const only = (side: "left" | "right", count = 3) => Array.from({ length: count }, () => ({ amount: 8, side }));
  const loads = (...numbers: number[]) => numbers.map((n) => shown(`Load (kg) set ${n} Bench Press`));
  const change = async (number: number, load: string, reps = "8") => {
    await fill(`Load (kg) set ${number} Bench Press`, load);
    await fill(`Reps set ${number} Bench Press`, reps);
    await tap(`Log set ${number} Bench Press`);
  };
  const setTypeOf = async (number: number, type: "Failure" | "Drop") => {
    await tap(`Options set ${number} Bench Press`);
    await fireEvent.press(screen.getByRole("radio", { name: `${type} set ${number} Bench Press` }));
    await tap(`Done set ${number} Bench Press`);
  };

  it("carries a load changed on a side with no history to the sets filled from history", async () => {
    await oneSided(only("left"));
    await tap("Log set 1 Bench Press");
    expect(loads(2)).toEqual(["60"]);
    await change(2, "65");
    expect(loads(3, 5)).toEqual(["65", "65"]);
    // The side without history stays with the load it was done with.
    expect(loads(4)).toEqual(["65"]);
  });

  it("carries it from the left side too, when that is the one without history", async () => {
    await oneSided(only("right"));
    await change(1, "60");
    await tap("Log set 2 Bench Press");
    await change(3, "65");
    expect(loads(4, 6)).toEqual(["65", "65"]);
  });

  it("carries it from a Failure set, and from one beyond its side's sets of last time", async () => {
    await oneSided([...only("left", 1), ...only("right")]);
    await tap("Log set 1 Bench Press");
    await tap("Log set 2 Bench Press");
    await setTypeOf(3, "Failure");
    await change(3, "65");
    expect(loads(4, 6)).toEqual(["65", "65"]);
  });

  it("carries a second change, made to a set filled with a changed load", async () => {
    await oneSided(only("left"));
    await change(1, "65");
    expect(loads(2)).toEqual(["65"]);
    await change(2, "70");
    expect(loads(3, 5)).toEqual(["70", "70"]);
  });

  it("carries nothing from a set filled from a drop set", async () => {
    await oneSided(only("left"));
    await tap("Log set 1 Bench Press");
    await setTypeOf(2, "Drop");
    await change(2, "45");
    // Filled with the drop set's 45.
    await tap("Add set Bench Press");
    await change(4, "60");
    expect(loads(3, 5)).toEqual(["60", "60"]);
  });

  it("gives a warm-up nothing of last time's Hard Sets, and starts it from the Hard Set just logged", async () => {
    const { api, upper } = setup();
    await after(api, upper.id, [{ amount: 10 }, { amount: 9 }, { amount: 8 }]);
    await tap("Options set 1 Bench Press");
    await fireEvent.press(screen.getByRole("radio", { name: "Warm-up set 1 Bench Press" }));
    await tap("Done set 1 Bench Press");
    expect(shown("Reps set 1 Bench Press")).toBe("");
    // The first Hard Set stays last time's first.
    expect(shown("Reps set 2 Bench Press")).toBe("10");
    await tap("Log set 2 Bench Press");
    expect(shown("Reps set 1 Bench Press")).toBe("10");
  });

  it.each([
    { loadType: "bodyweight", loadKg: null, amount: 12, measure: "reps", field: "Reps", load: "Added load (kg)", shows: " × 12" },
    { loadType: "assisted", loadKg: 30, amount: 6, measure: "reps", field: "Reps", load: "Assistance (kg)", shows: "30 × 6" },
    { loadType: "distance", loadKg: null, amount: 0.4, measure: "km", field: "Distance (km)", load: null, shows: "0.4" },
  ] as const)("fills a $loadType Exercise with the same $measure", async ({ loadType, loadKg, amount, measure, field, load, shows }) => {
    const { api, upper } = setup();
    api.updateExercise("Bench_Press", { ...metadataOf(api.getExercise("Bench_Press")!), loadType });
    await after(api, upper.id, [{ amount, loadKg }], { measure });
    const amountShown = shown(`${field} set 1 Bench Press`);
    expect(load ? `${shown(`${load} set 1 Bench Press`)} × ${amountShown}` : amountShown).toBe(shows);
  });
});
