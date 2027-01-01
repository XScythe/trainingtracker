import { router, Stack } from "expo-router";
import { measured } from "../src/domain/set-prescription";
import { act, fireEvent, renderRouter, screen, within } from "expo-router/testing-library";
import HomeScreen from "../app/(tabs)/(train)/index";
import HistorySessionRoute from "../app/(tabs)/(train)/history/[id]";
import SessionReportRoute from "../app/(tabs)/(train)/sessions/[id]/report";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import { kg, km } from "../src/domain/units";
import { finishSession } from "./support/set-table";
import { showAllSets, WholePlanRoute } from "./support/whole-plan";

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
    api.recordSetLog(first.id, { setType: "working", measure: "reps", amount, loadKg: kg(loadKg), rir: null });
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
  await renderRouter(
    {
      _layout: Layout,
      index: HomeScreen,
      "history/[id]": HistorySessionRoute,
      "sessions/[id]/index": WholePlanRoute,
      "sessions/[id]/report": SessionReportRoute,
    },
    { initialUrl: url },
  );
  await showAllSets();
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
/** The elements with `testID` read exactly these texts, in this order. */
const expectTexts = (testID: string, texts: string[]) => {
  const elements = screen.queryAllByTestId(testID);
  expect(elements).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(elements[i]).toHaveTextContent(text, { exact: true });
};

/** The same, as they are read out. */
const expectNames = (testID: string, names: string[]) =>
  expect(screen.queryAllByTestId(testID).map((element) => element.props.accessibilityLabel)).toEqual(names);
/** Opens every Exercise of the Session Report to what its mark comes from. */
const openExercises = async () => {
  for (const row of screen.getAllByTestId("report-exercise")) await fireEvent.press(within(row).getByRole("button"));
};

describe("the Session Report", () => {
  it("opens when a Session is finished, with duration, Hard Sets and volume, and nothing to compare for a first Session", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "warm-up", measure: "reps", amount: 10, loadKg: kg(40), rir: null });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
    api.recordSetLog(session.exercises[0].id, { setType: "failure", measure: "reps", amount: 6, loadKg: kg(60), rir: 0 });
    clock += 52 * MINUTE;
    await openAt(api, `/sessions/${session.id}`);
    await finishSession();

    expect(screen).toHavePathname(`/sessions/${session.id}/report`);
    expect(screen.getByText("Upper A")).toBeTruthy();
    expect(screen.getByTestId("report-duration")).toHaveAccessibleName("Duration 52m");
    expect(screen.getByTestId("report-hard-sets")).toHaveAccessibleName("Hard Sets 2");
    expect(screen.getByTestId("report-volume")).toHaveAccessibleName("Total volume 840 kg");
    expect(screen.getByText("Mon, 2 Mar 2026")).toBeTruthy();
    await openExercises();
    expectNames("report-figure", ["Volume 840 kg", "Hard Sets 2", "Hard Sets 0"]);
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
    await openExercises();
    expectNames("report-comparison", ["Load 62.5 kg, better than 60 kg", "Reps 12, worse than 16"]);
    // The arrow and how much stand beside each figure; the figure of last time is only read out.
    expect(screen.queryByText(/than/)).toBeNull();
  });

  it("marks each total and each Exercise against last time, and opens an Exercise to what its mark comes from", async () => {
    const { api, upper } = setup();
    perform(api, upper.id, [
      [60, 8],
      [60, 8],
    ]);
    const second = perform(api, upper.id, [
      [60, 9],
      [60, 8],
      [55, 8],
    ]);
    await openAt(api, `/sessions/${second}/report`);
    expect(screen.getByTestId("report-duration-change")).toHaveAccessibleName("Duration same as last time");
    expect(screen.getByTestId("report-hard-sets-change")).toHaveAccessibleName("Hard Sets 1 more than last time");
    expect(screen.getByTestId("report-volume-change")).toHaveAccessibleName("Total volume 500 kg more than last time");
    // The load is the same, so the reps decide.
    const row = screen.getByRole("button", { name: "Bench Press, 60 kg × 9 · 8, 55 kg × 8, 9 reps, better than last time" });
    expect(screen.getByRole("button", { name: "Plank, No Hard Sets" })).toBeTruthy();
    expect(screen.queryAllByTestId("report-comparison")).toHaveLength(0);
    await fireEvent.press(row);
    expectNames("report-comparison", ["Load 60 kg, same as 60 kg", "Reps 25, better than 16"]);
    await fireEvent.press(row);
    expect(screen.queryAllByTestId("report-comparison")).toHaveLength(0);
  });

  it("marks nothing without a last time", async () => {
    const { api, upper } = setup();
    const id = perform(api, upper.id, [[60, 8]]);
    await openAt(api, `/sessions/${id}/report`);
    for (const total of ["duration", "hard-sets", "volume"]) expect(screen.queryByTestId(`report-${total}-change`)).toBeNull();
    expect(screen.queryByTestId("report-mark")).toBeNull();
  });

  it("lists the Session's Cardio Logs", async () => {
    const rowing: BundledExercise = { ...exercise("Rowing", "distance"), category: "cardio", movementPattern: "cardio" };
    const api = createAppDataApi(openTestDatabase(), [rowing]);
    api.createGymProfile(presetSettings("home-dumbbells"));
    const session = api.startSession();
    api.addCardioLog(session.id, { exerciseId: "Rowing", durationSeconds: 1500, distanceKm: km(4.2), intensity: "moderate" });
    api.finishSession(session.id);
    await openAt(api, `/sessions/${session.id}/report`);
    expect(screen.getByTestId("report-cardio")).toHaveTextContent(/Rowing · 25 min · 4\.2 km · moderate$/);
  });

  it("shows loads in the user's unit", async () => {
    const { api, upper } = setup("lb");
    const id = perform(api, upper.id, [[45, 10]]);
    await openAt(api, `/sessions/${id}/report`);
    expect(screen.getByTestId("report-volume")).toHaveAccessibleName("Total volume 992 lb");
  });
});

describe("how hard the Session was", () => {
  const answer = (label: string) => fireEvent.press(screen.getByRole("radio", { name: `${label} Session` }));

  it("is asked once it is finished, and two answers with room for more offer a set, which waits for a yes", async () => {
    const { api, upper } = setup();
    const sets: [number, number][] = [
      [20, 8],
      [20, 8],
      [20, 8],
    ];
    api.setSessionEffort(perform(api, upper.id, sets), 3);
    const id = perform(api, upper.id, sets);
    await openAt(api, `/sessions/${id}/report`);
    expect(screen.queryByTestId("plan-advice")).toBeNull();

    await answer("Hard");
    expect(api.getSession(id)!.effort).toBe(5);
    expect(screen.getByTestId("plan-advice")).toHaveTextContent(/^Do 4 sets of (Bench Press|Plank) instead of 3\.Room for more\. /);
    expect(api.listExerciseSlots(upper.id).map((s) => s.sets)).toEqual([3, 3]);
    await press("Do 4 sets of Bench Press");
    expect(api.listExerciseSlots(upper.id).map((s) => s.sets)).toEqual([4, 3]);
    expect(screen.getByTestId("plan-advice")).toHaveTextContent("Bench Press: 4 sets from next time.");
  });

  it("can be taken back, and says nothing about the plan while the answers are too few", async () => {
    const { api, upper } = setup();
    const id = perform(api, upper.id, [[20, 8]]);
    await openAt(api, `/sessions/${id}/report`);
    await answer("Very hard");
    expect(screen.queryByTestId("plan-advice")).toBeNull();
    await answer("Very hard");
    expect(api.getSession(id)!.effort).toBeNull();
    expect(screen.queryByTestId("plan-advice")).toBeNull();
  });
});

describe("the Session Report across history", () => {
  /** A finished Session of `templateId` whose first Exercise got these Set Logs. */
  const performWith = (api: AppDataApi, templateId: string, logs: [loadKg: number | null, amount: number][]) => {
    const session = api.startSession({ workoutTemplateId: templateId });
    for (const [loadKg, amount] of logs)
      api.recordSetLog(session.exercises[0].id, {
        setType: "working",
        ...measured(session.exercises[0].measure, { amount }),
        loadKg: loadKg === null ? null : kg(loadKg),
        rir: null,
      });
    clock += 52 * MINUTE;
    api.finishSession(session.id);
    clock += 24 * 60 * MINUTE;
    return session.id;
  };
  const bench = (loadType: LoadType) => ({ ...exercise("Bench Press", loadType) });
  const NEW_TYPE: LoadType = "bodyweight";

  it("shows one row for an Exercise that occurs twice, with one comparison and no repeated key", async () => {
    const { api, upper } = setup();
    api.addExerciseSlot(upper.id, "Bench_Press");
    const errors = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const run = (reps: number) => {
      const session = api.startSession({ workoutTemplateId: upper.id });
      for (const slot of session.exercises.filter((e) => e.exerciseId === "Bench_Press")) {
        api.recordSetLog(slot.id, { setType: "working", measure: "reps", amount: reps, loadKg: kg(60), rir: null });
      }
      clock += 52 * MINUTE;
      api.finishSession(session.id);
      clock += 24 * 60 * MINUTE;
      return session.id;
    };
    run(8);
    const second = run(9);
    await openAt(api, `/sessions/${second}/report`);
    // One row for Bench Press and one for Plank. The Personal Records below name Bench Press again.
    expect(screen.getAllByTestId("report-exercise")).toHaveLength(2);
    await openExercises();
    expectNames("report-figure", ["Volume 1,080 kg", "Hard Sets 2", "Hard Sets 0"]);
    expectNames("report-comparison", ["Load 60 kg, same as 60 kg", "Reps 18, better than 16"]);
    expect(errors.mock.calls.filter(([message]) => /same key/.test(String(message)))).toEqual([]);
  });

  /** An Exercise saved first with Load Type `first`, then changed to `changed`; a Session of each. Returns the second's id. */
  const afterLoadTypeChange = (
    first: LoadType,
    changed: LoadType,
    then: [loadKg: number | null, amount: number],
    before: [number | null, number],
  ) => {
    const db = openTestDatabase();
    const api = createAppDataApi(db, [bench(first)]);
    api.createGymProfile(presetSettings("home-dumbbells"));
    const program = api.createProgram({ name: "P", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Upper A");
    api.addExerciseSlot(template.id, "Bench_Press");
    performWith(api, template.id, [before]);
    const later = createAppDataApi(db, [bench(first)]);
    later.updateExercise("Bench_Press", { ...later.getExercise("Bench_Press")!, loadType: changed });
    return { api: later, id: performWith(later, template.id, [then]) };
  };

  it("compares only the reps once the Exercise changed between rep-counting Load Types: a load added to the body weight is not an external load", async () => {
    const { api, id } = afterLoadTypeChange("external", NEW_TYPE, [10, 12], [60, 8]);
    await openAt(api, `/sessions/${id}/report`);
    expect(screen).toHavePathname(`/sessions/${id}/report`);
    await openExercises();
    expectNames("report-comparison", ["Reps 12, better than 8"]);
  });

  it("compares nothing once the Exercise changed to a Load Type that measures differently", async () => {
    const { api, id } = afterLoadTypeChange("external", "time", [null, 45], [60, 8]);
    await openAt(api, `/sessions/${id}/report`);
    await openExercises();
    expectNames("report-figure", ["Hard Sets 1"]);
    expect(screen.queryAllByTestId("report-comparison")).toHaveLength(0);
    expect(screen.queryByTestId("report-mark")).toBeNull();
  });

  it("names the Load Type on each row of an Exercise performed under two, and only then", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 8, loadKg: kg(60), rir: null });
    api.updateExercise("Bench_Press", { ...api.getExercise("Bench_Press")!, loadType: "bodyweight" });
    const again = api.addSessionExercise(session.id, "Bench_Press");
    api.recordSetLog(again.id, { setType: "working", measure: "reps", amount: 12, loadKg: null, rir: null });
    api.finishSession(session.id);
    await openAt(api, `/sessions/${session.id}/report`);
    expect(screen.getByText("Bench Press · External weight")).toBeTruthy();
    expect(screen.getByText("Bench Press · Bodyweight with added load")).toBeTruthy();
    expect(screen.getByText("Plank")).toBeTruthy();
  });

  it("compares a weighted hold's load and seconds", async () => {
    const { api, upper } = setup();
    const hold = (loadKg: number | null, seconds: number) => {
      const session = api.startSession({ workoutTemplateId: upper.id });
      const plank = session.exercises[1];
      api.recordSetLog(plank.id, {
        setType: "working",
        measure: "seconds",
        amount: seconds,
        loadKg: loadKg === null ? null : kg(loadKg),
        rir: null,
      });
      clock += 52 * MINUTE;
      api.finishSession(session.id);
      clock += 24 * 60 * MINUTE;
      return session.id;
    };
    hold(5, 60);
    const second = hold(10, 45);
    await openAt(api, `/sessions/${second}/report`);
    expect(screen).toHavePathname(`/sessions/${second}/report`);
    await openExercises();
    expectNames("report-comparison", ["Load 10 kg, better than 5 kg", "Seconds 45, worse than 60"]);
  });

  it("shows equivalent distances as the same, with no floating-point digits", async () => {
    const db = openTestDatabase();
    const api = createAppDataApi(db, [exercise("Run", "distance")]);
    api.createGymProfile(presetSettings("home-dumbbells"));
    const program = api.createProgram({ name: "P", goalProfile: "Hypertrophy" });
    const template = api.addWorkoutTemplate(program.id, "Cardio");
    api.addExerciseSlot(template.id, "Run");
    performWith(api, template.id, [[null, 0.3]]);
    const second = performWith(api, template.id, [
      [null, 0.1],
      [null, 0.2],
    ]);
    await openAt(api, `/sessions/${second}/report`);
    expect(screen).toHavePathname(`/sessions/${second}/report`);
    await openExercises();
    expectNames("report-comparison", ["Distance 0.3 km, same as 0.3 km"]);
  });
});

describe("past Sessions on Train", () => {
  it("lists Sessions newest first, and opening one shows its Set Logs", async () => {
    const { api, upper, lower } = setup();
    perform(api, upper.id, [
      [60, 8],
      [65, 6],
    ]);
    perform(api, lower.id, [[20, 12]]);
    await openAt(api);
    const rows = screen.getAllByTestId("history-session");
    expect(rows.map((r) => r.props.accessibilityLabel)).toEqual([
      "Open Lower A Tue, 3 Mar 2026, 1 Hard Set",
      "Open Upper A Mon, 2 Mar 2026, 2 Hard Sets",
    ]);

    await fireEvent.press(rows[1]);
    expect(screen).toHavePathname(`/sessions/${api.listSessions()[1].id}/report`);
    await press("Edit Session");
    expect(screen.getByText("Upper A")).toBeTruthy();
    expect(screen.getByText(/Mon, 2 Mar 2026 · 52m/)).toBeTruthy();
    expectTexts("history-exercise-name", ["Bench Press", "Plank"]);
    expectNames("set-log", ["1. 60 kg × 8 reps · working", "2. 65 kg × 6 reps · working"]);
  });

  it("opens the report of the Session that was pressed, not the latest, and again with what was edited since", async () => {
    const { api, upper } = setup();
    const older = perform(api, upper.id, [
      [60, 8],
      [60, 8],
    ]);
    perform(api, upper.id, [[70, 5]]);
    await openAt(api);
    await fireEvent.press(screen.getAllByTestId("history-session")[1]);
    expect(screen).toHavePathname(`/sessions/${older}/report`);
    expect(screen.getByTestId("report-volume")).toHaveAccessibleName("Total volume 960 kg");
    expect(screen.getByText("Mon, 2 Mar 2026")).toBeTruthy();

    await press("Edit Session");
    await press("Delete set 2 Bench Press");
    await act(async () => router.back());
    expect(screen.getByTestId("report-hard-sets")).toHaveAccessibleName("Hard Sets 1");
    expect(screen.getByTestId("report-volume")).toHaveAccessibleName("Total volume 480 kg");
  });

  it("opens a freestyle Session's report, with a repeated Exercise on one row", async () => {
    const { api } = setup();
    const session = api.startSession();
    for (const reps of [8, 6]) {
      const added = api.addSessionExercise(session.id, "Bench_Press");
      api.recordSetLog(added.id, { setType: "working", measure: "reps", amount: reps, loadKg: kg(50), rir: null });
    }
    api.finishSession(session.id);
    await openAt(api);
    await fireEvent.press(screen.getByTestId("history-session"));
    await openExercises();
    expectNames("report-figure", ["Volume 700 kg", "Hard Sets 2"]);
    expect(screen.getAllByTestId("report-exercise")).toHaveLength(1);
  });

  it("says so when there are no Sessions, and leaves out the unfinished one", async () => {
    const { api, upper } = setup();
    api.startSession({ workoutTemplateId: upper.id });
    await openAt(api);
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
    await openAt(api);
    await fireEvent.press(screen.getByTestId("history-session"));
    await press("Edit Session");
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

    expectNames("set-log", ["1. 62.5 kg × 9 reps · failure · no reps left", "2. 60 kg × 7 reps · working"]);
    expect(api.getSession(id)!.exercises[0].setLogs[0]).toMatchObject({ setType: "failure", amount: 9, loadKg: 62.5, rir: 0 });
  });

  it.each(["kg", "lb"] as const)(
    "saves an edit that leaves the load alone without changing the load that was saved, in %s",
    async (unit) => {
      const { api, upper } = setup(unit);
      const id = perform(api, upper.id, [[62.55, 8]]);
      await openAt(api);
      await fireEvent.press(screen.getByTestId("history-session"));
      await press("Edit Session");
      await press("Edit set 1 Bench Press");
      await fireEvent.press(screen.getByRole("radio", { name: "RIR 1 set 1 Bench Press" }));
      await press("Save set 1 Bench Press");
      expect(api.getSession(id)!.exercises[0].setLogs[0]).toMatchObject({ loadKg: 62.55, rir: 1 });
    },
  );

  it("takes a load typed with a decimal comma", async () => {
    const { api, id } = await detail();
    await press("Edit set 1 Bench Press");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Bench Press"), "62,5");
    await press("Save set 1 Bench Press");
    expect(api.getSession(id)!.exercises[0].setLogs[0].loadKg).toBe(62.5);
  });

  it("will not save an invalid edit, and cancelling keeps the Set Log as it was", async () => {
    const { api, id } = await detail();
    await press("Edit set 2 Bench Press");
    await fireEvent.changeText(screen.getByLabelText("Reps set 2 Bench Press"), "0");
    expect(screen.getByText("reps must be a whole number from 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save set 2 Bench Press" })).toBeDisabled();
    await press("Cancel set 2 Bench Press");
    expect(screen.getByLabelText("2. 60 kg × 7 reps · working")).toBeTruthy();
    expect(api.getSession(id)!.exercises[0].setLogs[1].amount).toBe(7);
  });

  it("deletes a Set Log", async () => {
    const { api, id } = await detail();
    await press("Delete set 1 Bench Press");
    expectNames("set-log", ["1. 60 kg × 7 reps · working"]);
    expect(api.getSession(id)!.exercises[0].setLogs).toHaveLength(1);
  });

  it("deletes the whole Session only after asking, and Next Up moves back", async () => {
    const { api, id, upper, lower } = await detail();
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(lower.id);
    await press("Delete Session");
    expect(screen.getByText("This also deletes its 2 Set Logs. This cannot be undone.")).toBeTruthy();
    // The question comes over the screen: the button that asked is still where it was.
    expect(screen.getByRole("button", { name: "Delete Session" })).toBeTruthy();
    await press("Keep Upper A");
    expect(api.getSession(id)).not.toBeNull();

    await press("Delete Session");
    await press("Delete Session Upper A");
    expect(api.getSession(id)).toBeNull();
    // Back on Train, which no longer shows it.
    expect(screen).toHavePathname("/");
    expect(screen.getByText("No Sessions yet.")).toBeTruthy();
    expect(api.getNextUp()?.workoutTemplate?.id).toBe(upper.id);
  });

  it("changes what the next Session of the Exercise is pre-filled with", async () => {
    const { api, upper } = await detail();
    await press("Edit set 1 Bench Press");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Bench Press"), "50");
    await press("Save set 1 Bench Press");
    await press("Delete set 2 Bench Press");
    const next = api.startSession({ workoutTemplateId: upper.id });
    await act(async () => router.push(`/sessions/${next.id}`));
    expect(screen.getByLabelText("Load (kg) set 1 Bench Press")).toHaveDisplayValue("50");
    expect(screen.getByLabelText("Reps set 1 Bench Press")).toHaveDisplayValue("8");
  });

  it("shows the logs of a freestyle Session, holds and distances included", async () => {
    const api = createAppDataApi(openTestDatabase(), [exercise("Plank", "time"), exercise("Run", "distance")]);
    api.createGymProfile(presetSettings("home-dumbbells"));
    const session = api.startSession();
    const plank = api.addSessionExercise(session.id, "Plank");
    const run = api.addSessionExercise(session.id, "Run");
    api.recordSetLog(plank.id, { setType: "working", measure: "seconds", amount: 45, loadKg: kg(10), rir: null });
    api.recordSetLog(run.id, { setType: "working", measure: "km", amount: km(2.5), loadKg: null, rir: null });
    api.finishSession(session.id);
    await openAt(api, `/history/${session.id}`);
    expect(screen).toHavePathname(`/history/${session.id}`);
    expectTexts("history-exercise-name", ["Plank", "Run"]);
    expectNames("set-log", ["1. 10 kg × 45 s · working", "1. 2.5 km · working"]);
  });

  it.each(["a Workout Template's", "a freestyle"] as const)(
    "shows the Cardio Logs of %s Session, and deletes them with it",
    async (kind) => {
      const rowing: BundledExercise = { ...exercise("Rowing", "distance"), category: "cardio", movementPattern: "cardio" };
      const api = createAppDataApi(openTestDatabase(), [exercise("Bench Press"), rowing]);
      api.createGymProfile(presetSettings("home-dumbbells"));
      const program = api.createProgram({ name: "Upper", goalProfile: "Hypertrophy" });
      const template = api.addWorkoutTemplate(program.id, "Upper A");
      api.addExerciseSlot(template.id, "Bench_Press");
      const session = api.startSession({ workoutTemplateId: kind === "a freestyle" ? null : template.id });
      api.addCardioLog(session.id, { exerciseId: "Rowing", durationSeconds: 1500, distanceKm: km(4.2), intensity: "moderate" });
      api.addCardioLog(session.id, { exerciseId: "Rowing", durationSeconds: 90, distanceKm: null, intensity: "vigorous" });
      api.finishSession(session.id);
      await openAt(api, `/history/${session.id}`);

      expectTexts("cardio-log", ["Rowing · 25 min · 4.2 km · moderate", "Rowing · 1 min 30 s · vigorous"]);
      await press("Delete Session");
      expect(screen.getByText("This also deletes its 2 Cardio Logs. This cannot be undone.")).toBeTruthy();
      await press(`Delete Session ${session.title}`);
      expect(api.getSession(session.id)).toBeNull();
    },
  );

  it("says so for a Session that does not exist", async () => {
    const { api } = setup();
    await openAt(api, "/history/missing");
    expect(screen.getByText("Session not found.")).toBeTruthy();
  });
});

describe("a report on a long history", () => {
  /** How many Sessions were read as lists while `run` ran. */
  const listedWhile = async (api: AppDataApi, run: () => Promise<unknown>) => {
    const list = jest.spyOn(api, "listSessions");
    await run();
    return list.mock.results.flatMap((result) => result.value as unknown[]).length;
  };

  it("reads the Sessions of its week, not all there are, and still offers Compare", async () => {
    const { api, upper } = setup();
    api.setGoalProfile("Hypertrophy");
    const ids = Array.from({ length: 30 }, () => {
      clock += 6 * 24 * 60 * MINUTE;
      return perform(api, upper.id, [[60, 8]]);
    });
    expect(await listedWhile(api, () => openAt(api, `/sessions/${ids[29]}/report`))).toBeLessThan(10);
    expect(screen.getByRole("button", { name: `Compare ${api.getSession(ids[29])!.title}` })).toBeTruthy();
  });

  it("offers Compare on the first Session of a Workout Template once there is a later one", async () => {
    const { api, upper } = setup();
    const first = perform(api, upper.id, [[60, 8]]);
    perform(api, upper.id, [[60, 8]]);
    await openAt(api, `/sessions/${first}/report`);
    expect(screen.getByRole("button", { name: `Compare ${api.getSession(first)!.title}` })).toBeTruthy();
  });
});

describe("the Session Report's comparison in lb", () => {
  it("calls two loads that read the same the same", async () => {
    const { api, upper } = setup("lb");
    // 20 kg from the plates, then the 44.1 lb it reads as, typed.
    perform(api, upper.id, [[20, 8]]);
    const id = perform(api, upper.id, [[44.1 / 2.2046226218, 8]]);
    await openAt(api, `/sessions/${id}/report`);
    expect(screen).toHavePathname(`/sessions/${id}/report`);
    await openExercises();
    expectNames("report-comparison", ["Load 44.1 lb, same as 44.1 lb", "Reps 8, same as 8"]);
  });

  it("gives distances in miles, to two decimal places", async () => {
    const api = createAppDataApi(openTestDatabase(), [exercise("Run", "distance")]);
    api.setWeightUnit("lb");
    api.createGymProfile(presetSettings("home-dumbbells"));
    const template = api.addWorkoutTemplate(api.createProgram({ name: "Cardio", goalProfile: "Hypertrophy" }).id, "Runs");
    api.addExerciseSlot(template.id, "Run");
    const run = (miles: number) => {
      const session = api.startSession({ workoutTemplateId: template.id });
      const amount = km(miles * 1.609344);
      api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "km", amount, loadKg: null, rir: null });
      clock += 24 * 60 * MINUTE;
      api.finishSession(session.id);
      return session.id;
    };
    run(1.5);
    const further = run(2);
    await openAt(api, `/sessions/${further}/report`);
    expect(screen).toHavePathname(`/sessions/${further}/report`);
    await openExercises();
    expectNames("report-comparison", ["Distance 2 mi, better than 1.5 mi"]);
  });
});

describe("the Session Report's body weight", () => {
  const DAY = 24 * 60 * MINUTE;
  const toBodyweight = (api: AppDataApi) =>
    api.updateExercise("Bench_Press", { ...api.getExercise("Bench_Press")!, loadType: "bodyweight" });

  it("measures a bodyweight Exercise with the latest Weigh-in on or before the Session's day", async () => {
    const { api, upper } = setup();
    toBodyweight(api);
    api.addWeighIn({ weightKg: kg(80), recordedAt: clock - DAY });
    const id = perform(api, upper.id, [[10, 5]]);
    // Recorded the day after the Session, so it says nothing about it.
    api.addWeighIn({ weightKg: kg(100), recordedAt: clock });
    await openAt(api, `/sessions/${id}/report`);
    // (64% of 80 kg, as a push moves, + 10 kg added) × 5 reps.
    expect(screen.getByTestId("report-volume")).toHaveAccessibleName("Total volume 306 kg");
  });

  it("counts only the added load before the first Weigh-in", async () => {
    const { api, upper } = setup();
    toBodyweight(api);
    const id = perform(api, upper.id, [[10, 5]]);
    api.addWeighIn({ weightKg: kg(80), recordedAt: clock });
    await openAt(api, `/sessions/${id}/report`);
    expect(screen.getByTestId("report-volume")).toHaveAccessibleName("Total volume 50 kg");
  });

  it("adds no body weight to sets logged before the Exercise became a bodyweight one", async () => {
    const { api, upper } = setup();
    api.addWeighIn({ weightKg: kg(80), recordedAt: clock });
    const id = perform(api, upper.id, [[60, 8]]);
    toBodyweight(api);
    await openAt(api, `/sessions/${id}/report`);
    expect(screen.getByTestId("report-volume")).toHaveAccessibleName("Total volume 480 kg");
  });
});
