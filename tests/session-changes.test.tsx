import { router, Stack } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import AddSessionExerciseRoute from "../app/(tabs)/(train)/sessions/[id]/add-exercise";
import SwapSessionExerciseRoute from "../app/(tabs)/(train)/sessions/[id]/swap";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { sql } from "drizzle-orm";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { migrateToLatest, openTestDatabase, seedAtOldVersion } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";
import { chooseExercise, offers, reorder } from "./support/set-table";
import { showAllSets, WholePlanRoute } from "./support/whole-plan";

jest.setTimeout(60000);

const exercise = (
  name: string,
  equipment: string,
  movementPattern: string,
  loadType: LoadType = "external",
  primaryMuscles = ["chest"],
): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment,
  level: null,
  category: "strength",
  primaryMuscles,
  secondaryMuscles: [],
  instructions: [],
  movementPattern: movementPattern as BundledExercise["movementPattern"],
  equipmentCategories: [],
  loadType,
  unilateral: false,
  cues: [],
});

/** A commercial gym; Upper A is Bench Press (barbell), Fly (cable) and Pec Deck (machine). */
const setup = () => {
  const api = createAppDataApi(openTestDatabase(), [
    exercise("Bench Press", "barbell", "horizontal push"),
    exercise("Dumbbell Press", "dumbbell", "horizontal push"),
    exercise("Fly", "cable", "isolation"),
    exercise("Pec Deck", "machine", "isolation"),
    exercise("Plank", "body only", "core", "time", ["abdominals"]),
  ]);
  api.setWeightUnit("kg");
  api.createGymProfile(presetSettings("commercial"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" });
  const upper = api.addWorkoutTemplate(program.id, "Upper A");
  for (const id of ["Bench_Press", "Fly", "Pec_Deck"]) api.addExerciseSlot(upper.id, id);
  return { api, upper };
};

const openAt = async (api: AppDataApi, url: string) => {
  const Layout = () => (
    <AppDataProvider api={api}>
      <Stack />
    </AppDataProvider>
  );
  await renderRouter(
    {
      _layout: Layout,
      "sessions/[id]/index": WholePlanRoute,
      "sessions/[id]/add-exercise": AddSessionExerciseRoute,
      "sessions/[id]/swap": SwapSessionExerciseRoute,
    },
    { initialUrl: url },
  );
  await showAllSets();
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const names = () => screen.queryAllByTestId("session-exercise-name").map((e) => e.props.children as string);
const textOf = (testID: string) => screen.queryAllByTestId(testID).map((e) => e.props.children as string);

describe("changing the plan mid-Session", () => {
  it("swaps an Exercise for an Alternative mid-Session; sets already recorded stay with the original", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", measure: "reps", amount: 6, loadKg: kg(80), rir: 2 });
    await openAt(api, `/sessions/${session.id}`);
    expect(names()).toEqual(["Bench Press", "Fly", "Pec Deck"]);

    await chooseExercise("Swap", "Bench Press");
    expect(screen).toHavePathname(`/sessions/${session.id}/swap`);
    expect(screen.getByText("Same Pattern")).toBeTruthy();
    expect(screen.getByText("Same Muscles")).toBeTruthy();
    // Same Pattern: the other equipment of its pattern; Same Muscles: the rest, without repeating the first list.
    expect(screen.getByRole("button", { name: "Swap to Dumbbell Press" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Swap to Fly" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Swap to Plank" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Swap to Bench Press" })).toBeNull();

    await press("Swap to Dumbbell Press");
    expect(screen).toHavePathname(`/sessions/${session.id}`);
    expect(names()).toEqual(["Dumbbell Press", "Fly", "Pec Deck"]);
    expect(screen.getByText("Swapped out · 1 set")).toBeTruthy();
    expect(textOf("not-performed-name")).toEqual(["Bench Press"]);
    await press("Show sets Bench Press");
    expect(screen.getByTestId("not-performed-set-log")).toHaveTextContent("1. 80 kg × 6 reps · working · 2 reps left");
    expect(screen.queryAllByTestId("set-log")).toHaveLength(0);

    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Dumbbell Press"), "30");
    await fireEvent.changeText(screen.getByLabelText("Reps set 1 Dumbbell Press"), "10");
    await press("Log set 1 Dumbbell Press");
    expect(screen.getAllByTestId("set-log")).toHaveLength(1);
    const [bench, dumbbell] = api.getSession(session.id)!.exercises;
    expect([bench.exerciseId, bench.setLogs.length, dumbbell.exerciseId, dumbbell.setLogs.length]).toEqual([
      "Bench_Press",
      1,
      "Dumbbell_Press",
      1,
    ]);
    expect(api.listExerciseSlots(upper.id)[0].exerciseId).toBe("Bench_Press");
  });

  it("offers never an Excluded Exercise, nor one the active Gym Profile cannot support", async () => {
    const { api, upper } = setup();
    api.excludeExercise("Fly");
    api.createGymProfile({ ...presetSettings("commercial"), name: "Barbell only", equipment: ["barbell"] });
    const barbellOnly = api.listGymProfiles().find((p) => p.name === "Barbell only")!;
    api.setActiveGymProfile(barbellOnly.id);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await chooseExercise("Swap", "Bench Press");
    expect(screen.queryByRole("button", { name: "Swap to Fly" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Swap to Dumbbell Press" })).toBeNull();
    expect(screen.getByText("No Alternatives for the active Gym Profile.")).toBeTruthy();
    // No dead end: any Exercise can be searched for.
    await press("Another Exercise");
    expect(screen.getByLabelText("Search exercises")).toBeTruthy();
  });

  it("goes back from the search to the Alternatives, and swaps for what is found there", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await chooseExercise("Swap", "Bench Press");
    await press("Another Exercise");
    await fireEvent.changeText(screen.getByLabelText("Search exercises"), "Press");
    expect(await screen.findByRole("button", { name: "Swap to Bench Press" })).toBeDisabled();
    // Back is back to the Alternatives, and only from there to the Session.
    await act(async () => router.back());
    expect(screen.queryByLabelText("Search exercises")).toBeNull();
    expect(screen).toHavePathname(`/sessions/${session.id}/swap`);
    await press("Another Exercise");
    await fireEvent.changeText(screen.getByLabelText("Search exercises"), "Plank");
    await fireEvent.press(await screen.findByRole("button", { name: "Swap to Plank" }));
    expect(screen).toHavePathname(`/sessions/${session.id}`);
    expect(names()[0]).toBe("Plank");
  });

  it("can also update the Workout Template, when the Exercise came from one", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await chooseExercise("Swap", "Bench Press");
    const option = screen.getByRole("switch", { name: "Also update the Workout Template" });
    expect(option).not.toBeChecked();
    await fireEvent(option, "valueChange", true);
    await press("Swap to Dumbbell Press");
    expect(api.listExerciseSlots(upper.id).map((s) => s.exerciseId)).toEqual(["Dumbbell_Press", "Fly", "Pec_Deck"]);
  });

  it("leaves the Workout Template alone by default", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await chooseExercise("Swap", "Fly");
    await press("Swap to Pec Deck");
    expect(api.listExerciseSlots(upper.id).map((s) => s.exerciseId)).toEqual(["Bench_Press", "Fly", "Pec_Deck"]);
  });

  it("has no template option for an Exercise added freestyle", async () => {
    const { api } = setup();
    const session = api.startSession();
    const added = api.addSessionExercise(session.id, "Bench_Press");
    await openAt(api, `/sessions/${session.id}/swap?sessionExerciseId=${added.id}`);
    expect(screen.queryByRole("switch", { name: "Also update the Workout Template" })).toBeNull();
  });

  it("skips an Exercise: it is recorded as skipped, not deleted", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await chooseExercise("Skip", "Fly");
    expect(names()).toEqual(["Bench Press", "Pec Deck"]);
    expect(screen.getByText("Skipped")).toBeTruthy();
    expect(textOf("not-performed-name")).toEqual(["Fly"]);
    expect(api.getSession(session.id)!.exercises.map((e) => e.status)).toEqual(["active", "skipped", "active"]);
  });

  it("adds an Exercise during the Session", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await press("Add Exercise");
    await press("Add Plank");
    expect(names()).toEqual(["Bench Press", "Fly", "Pec Deck", "Plank"]);
  });

  it("reorders the remaining Exercises", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    // The first has nowhere up to go, the last nowhere down.
    await reorder("Move up", "Bench Press");
    await reorder("Move down", "Pec Deck");
    expect(names()).toEqual(["Bench Press", "Fly", "Pec Deck"]);
    await reorder("Move down", "Bench Press");
    expect(names()).toEqual(["Fly", "Bench Press", "Pec Deck"]);
    await reorder("Move up", "Pec Deck");
    expect(names()).toEqual(["Fly", "Pec Deck", "Bench Press"]);
    await chooseExercise("Skip", "Pec Deck");
    await reorder("Move up", "Bench Press");
    expect(names()).toEqual(["Bench Press", "Fly"]);
    expect(api.getSession(session.id)!.exercises.map((e) => e.exerciseId)).toEqual(["Bench_Press", "Pec_Deck", "Fly"]);
  });

  it("moves a Superset's Exercises within it, and the Superset as a block", async () => {
    const { api, upper } = setup();
    const [bench, fly] = api.listExerciseSlots(upper.id);
    api.groupSuperset(upper.id, [bench.id, fly.id]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    // It is the first of its Superset, which nothing leaves.
    await reorder("Move up", "Bench Press");
    expect(screen.getByTestId("superset")).toHaveAccessibleName("Superset Bench Press + Fly");
    await reorder("Move down", "Bench Press");
    expect(screen.getByTestId("superset")).toHaveAccessibleName("Superset Fly + Bench Press");
    await reorder("Move down", "Fly", "Fly + Bench Press");
    expect(names()).toEqual(["Pec Deck", "Fly", "Bench Press"]);
  });

  /** Holds the drag handle of `name` in the open Reorder sheet and lets it go `dy` dp further down. */
  const drag = async (name: string, dy: number) => {
    const handle = screen.getByLabelText(`Reorder ${name}`);
    await fireEvent(handle, "responderGrant", { nativeEvent: { pageY: 300 } });
    await fireEvent(handle, "responderMove", { nativeEvent: { pageY: 300 + dy } });
    await fireEvent(screen.getByLabelText(`Reorder ${name}`), "responderRelease", { nativeEvent: { pageY: 300 + dy } });
  };
  const exerciseIds = (api: AppDataApi, sessionId: string) => api.getSession(sessionId)!.exercises.map((e) => e.exerciseId);

  it.each([
    { gesture: "one row down", name: "Bench Press", dy: 52, order: ["Fly", "Bench_Press", "Pec_Deck"] },
    { gesture: "two rows up", name: "Pec Deck", dy: -104, order: ["Pec_Deck", "Bench_Press", "Fly"] },
    { gesture: "far past the end", name: "Bench Press", dy: 900, order: ["Fly", "Pec_Deck", "Bench_Press"] },
    { gesture: "far past the start", name: "Fly", dy: -900, order: ["Fly", "Bench_Press", "Pec_Deck"] },
    { gesture: "less than half a row", name: "Bench Press", dy: 20, order: ["Bench_Press", "Fly", "Pec_Deck"] },
  ])("moves an Exercise by its drag handle: $gesture", async ({ name, dy, order }) => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await chooseExercise("Reorder", "Bench Press");
    await drag(name, dy);
    expect(exerciseIds(api, session.id)).toEqual(order);
  });

  it("drags a Superset as one row, and its Exercises within it", async () => {
    const { api, upper } = setup();
    const [bench, fly] = api.listExerciseSlots(upper.id);
    api.groupSuperset(upper.id, [bench.id, fly.id]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await chooseExercise("Reorder", "Pec Deck");
    await drag("Bench Press + Fly", 52);
    expect(exerciseIds(api, session.id)).toEqual(["Pec_Deck", "Bench_Press", "Fly"]);
    await drag("Fly", -52);
    expect(exerciseIds(api, session.id)).toEqual(["Pec_Deck", "Fly", "Bench_Press"]);
  });

  it("leaves the order as it was when the drag is taken away", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await chooseExercise("Reorder", "Bench Press");
    const handle = screen.getByLabelText("Reorder Bench Press");
    await fireEvent(handle, "responderGrant", { nativeEvent: { pageY: 300 } });
    await fireEvent(handle, "responderMove", { nativeEvent: { pageY: 404 } });
    await fireEvent(screen.getByLabelText("Reorder Bench Press"), "responderTerminate", { nativeEvent: { pageY: 404 } });
    expect(exerciseIds(api, session.id)).toEqual(["Bench_Press", "Fly", "Pec_Deck"]);
  });

  it("has no step buttons to reorder with, in the ⋮ or in the Reorder sheet", async () => {
    const { api, upper } = setup();
    const [bench, fly] = api.listExerciseSlots(upper.id);
    api.groupSuperset(upper.id, [bench.id, fly.id]);
    await openAt(api, `/sessions/${api.startSession({ workoutTemplateId: upper.id }).id}`);
    const steps = () => screen.queryAllByRole("button", { name: /^Move / });
    await press("Options Bench Press");
    expect(steps()).toEqual([]);
    await press("Reorder Bench Press");
    expect(steps()).toEqual([]);
  });

  it("changes nothing once the Session is finished", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.finishSession(session.id);
    await openAt(api, `/sessions/${session.id}`);
    for (const action of ["Swap", "Skip", "Reorder"]) expect(await offers(action, "Bench Press")).toBe(false);
  });
});

describe("the template option follows the Exercise Slot that can still be updated", () => {
  const option = () => screen.queryByRole("switch", { name: "Also update the Workout Template" });
  const swapPath = (sessionId: string, sessionExerciseId: string) => `/sessions/${sessionId}/swap?sessionExerciseId=${sessionExerciseId}`;

  it.each([
    [
      "its Exercise Slot is deleted",
      (api: AppDataApi, upper: { id: string; programId: string }) => api.deleteExerciseSlot(api.listExerciseSlots(upper.id)[0].id),
    ],
    ["its Workout Template is deleted", (api: AppDataApi, upper: { id: string; programId: string }) => api.deleteWorkoutTemplate(upper.id)],
    ["its Program is deleted", (api: AppDataApi, upper: { id: string; programId: string }) => api.deleteProgram(upper.programId)],
  ])("is not offered once %s, so the swap cannot silently change only the Session", async (_, remove) => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    remove(api, upper);
    await openAt(api, swapPath(session.id, session.exercises[0].id));
    expect(option()).toBeNull();
  });

  it("is offered for the Exercises whose slots remain, and for the Exercise swapped in", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.deleteExerciseSlot(api.listExerciseSlots(upper.id)[0].id);
    await openAt(api, swapPath(session.id, session.exercises[1].id));
    expect(option()).toBeTruthy();
  });

  it("is offered for a Session from before slots were recorded, when its slot is the only one it can be", async () => {
    const db = openTestDatabase({ version: 7 });
    const before = createAppDataApi(db, [
      exercise("Bench Press", "barbell", "horizontal push"),
      exercise("Dumbbell Press", "dumbbell", "horizontal push"),
    ]);
    before.createGymProfile(presetSettings("commercial"));
    const program = seedAtOldVersion(db, () => before.createProgram({ name: "Upper Lower", goalProfile: "Hypertrophy" }));
    const template = seedAtOldVersion(db, () => before.addWorkoutTemplate(program.id, "Upper A"));
    seedAtOldVersion(db, () => before.addExerciseSlot(template.id, "Bench_Press"));
    const prescription = JSON.stringify({
      sets: 3,
      measure: "reps",
      min: 5,
      max: 8,
      rir: null,
      restSeconds: 120,
      loadKg: null,
    });
    db.run(sql`INSERT INTO sessions (id, workout_template_id, title, started_at) VALUES ('s1', ${template.id}, 'Upper A', 1000)`);
    db.run(
      sql`INSERT INTO session_exercises (id, session_id, position, exercise_id, load_type, prescription) VALUES ('e1', 's1', 0, 'Bench_Press', 'external', ${prescription})`,
    );
    migrateToLatest(db);
    const api = createAppDataApi(db, [
      exercise("Bench Press", "barbell", "horizontal push"),
      exercise("Dumbbell Press", "dumbbell", "horizontal push"),
    ]);
    // From the Session screen, as in the app: swapping goes back to it.
    await openAt(api, "/sessions/s1");
    await chooseExercise("Swap", "Bench Press");
    const toggle = option();
    expect(toggle).toBeTruthy();
    await fireEvent(toggle!, "valueChange", true);
    await press("Swap to Dumbbell Press");
    expect(api.listExerciseSlots(template.id).map((s) => s.exerciseId)).toEqual(["Dumbbell_Press"]);
  });
});

describe("skipping an Exercise keeps what is typed for the others", () => {
  const field = (label: string, name: string) => screen.getByLabelText(`${label} set 1 ${name}`).props.value as string;
  const setType = (n: number) => ["Warm-up", "Drop", "Failure"][n % 3];
  /** Types a load, an amount, a Set Type and a RIR for `name`'s first set; each Exercise gets values of its own. */
  const fill = async (name: string, n: number) => {
    await fireEvent.changeText(screen.getByLabelText(`Load (kg) set 1 ${name}`), `${20 + n}`);
    await fireEvent.changeText(screen.getByLabelText(`Reps set 1 ${name}`), `${5 + n}`);
    await press(`Options set 1 ${name}`);
    await fireEvent.press(screen.getByRole("radio", { name: `${setType(n)} set 1 ${name}` }));
    await fireEvent.press(screen.getByRole("radio", { name: `RIR ${(n % 5) + 1} set 1 ${name}` }));
    await press(`Done set 1 ${name}`);
  };
  const expectFilled = async (name: string, n: number) => {
    expect([field("Load (kg)", name), field("Reps", name)]).toEqual([`${20 + n}`, `${5 + n}`]);
    await press(`Options set 1 ${name}`);
    expect(screen.getByRole("radio", { name: `${setType(n)} set 1 ${name}` })).toBeChecked();
    expect(screen.getByRole("radio", { name: `RIR ${(n % 5) + 1} set 1 ${name}` })).toBeChecked();
    expect(screen.getByRole("radio", { name: `Working set 1 ${name}` })).not.toBeChecked();
    await press(`Done set 1 ${name}`);
  };
  const superset = async (members: string[]) => {
    const { api, upper } = setup();
    api.groupSuperset(
      upper.id,
      api
        .listExerciseSlots(upper.id)
        .filter((s) => members.includes(s.exerciseId))
        .map((s) => s.id),
    );
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    return { api, session };
  };
  const NAMES = ["Bench Press", "Fly", "Pec Deck"];

  it.each([
    ["Bench Press", "Fly"],
    ["Fly", "Bench Press"],
  ])("when a two-Exercise Superset becomes a single Exercise, %s skipped: %s keeps its fields", async (skipped, survivor) => {
    await superset(["Bench_Press", "Fly"]);
    await fill("Bench Press", 1);
    await fill("Fly", 2);
    await chooseExercise("Skip", skipped);
    expect(screen.queryByTestId("superset")).toBeNull();
    await expectFilled(survivor, survivor === "Bench Press" ? 1 : 2);
  });

  it.each([
    ["Bench Press", "Fly"],
    ["Fly", "Bench Press"],
  ])("keeps what is kept for repeating a recorded set when %s is skipped", async (skipped, survivor) => {
    const { api, session } = await superset(["Bench_Press", "Fly"]);
    await fill(survivor, 1);
    await press(`Log set 1 ${survivor}`);
    // The next set starts from the load and amount just logged, as a Working set with no RIR.
    await chooseExercise("Skip", skipped);
    expect(screen.getByLabelText(`Load (kg) set 2 ${survivor}`)).toHaveDisplayValue("21");
    expect(screen.getByLabelText(`Reps set 2 ${survivor}`)).toHaveDisplayValue("6");
    await press(`Options set 2 ${survivor}`);
    expect(screen.queryByRole("radio", { name: new RegExp(`^RIR \\d set 2 ${survivor}$`), checked: true })).toBeNull();
    expect(screen.getByRole("radio", { name: `Working set 2 ${survivor}` })).toBeChecked();
    await press(`Done set 2 ${survivor}`);
    await press(`Log set 2 ${survivor}`);
    const logs = api.getSession(session.id)!.exercises.find((e) => e.exerciseName === survivor)!.setLogs;
    expect(logs.map((l) => [l.amount, l.loadKg, l.rir])).toEqual([
      [6, 21, 2],
      [6, 21, null],
    ]);
  });

  const orders = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ];
  it.each(orders)(
    "a Superset of three reduced to one by skipping %s, %s: the survivor %s keeps its fields at each step",
    async (a, b, survivor) => {
      await superset(["Bench_Press", "Fly", "Pec_Deck"]);
      for (const [n, name] of NAMES.entries()) await fill(name, n);
      await chooseExercise("Skip", NAMES[a]);
      expect(screen.getByTestId("superset")).toBeTruthy();
      for (const n of [b, survivor]) await expectFilled(NAMES[n], n);
      await chooseExercise("Skip", NAMES[b]);
      expect(screen.queryByTestId("superset")).toBeNull();
      await expectFilled(NAMES[survivor], survivor);
    },
  );

  it("keeps a single Exercise's fields when it moves past a Superset", async () => {
    await superset(["Bench_Press", "Fly"]);
    await fill("Pec Deck", 2);
    await reorder("Move up", "Pec Deck");
    expect(names()).toEqual(["Pec Deck", "Bench Press", "Fly"]);
    await expectFilled("Pec Deck", 2);
  });

  it("keeps the fields of an Exercise skipped in a Superset out of the other Exercises", async () => {
    await superset(["Bench_Press", "Fly"]);
    await fill("Pec Deck", 0);
    await chooseExercise("Skip", "Bench Press");
    await expectFilled("Pec Deck", 0);
    expect(field("Reps", "Fly")).toBe("");
  });
});

it("leaves a skipped Exercise out of the Reorder sheet, and drags the others around it", async () => {
  const { api, upper } = setup();
  const session = api.startSession({ workoutTemplateId: upper.id });
  await openAt(api, `/sessions/${session.id}`);
  await chooseExercise("Skip", "Fly");
  await chooseExercise("Reorder", "Bench Press");
  expect(screen.queryByLabelText("Reorder Fly")).toBeNull();
  await fireEvent(screen.getByLabelText("Reorder Bench Press"), "accessibilityAction", { nativeEvent: { actionName: "increment" } });
  expect(names()).toEqual(["Pec Deck", "Bench Press"]);
});

it("offers no reordering when there is one Exercise", async () => {
  const { api } = setup();
  const session = api.startSession();
  api.addSessionExercise(session.id, "Bench_Press");
  await openAt(api, `/sessions/${session.id}`);
  await press("Options Bench Press");
  expect(screen.getByRole("button", { name: "Reorder Bench Press" })).toBeDisabled();
});

describe("removing an Exercise from the plan", () => {
  const remove = (name: string) => chooseExercise("Remove", name);

  it("takes it out of the plan with no line left behind, and Undo brings it back in its place", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await remove("Fly");
    expect(names()).toEqual(["Bench Press", "Pec Deck"]);
    expect(screen.queryAllByTestId("not-performed")).toHaveLength(0);
    expect(screen.getByText("Removed Fly")).toBeTruthy();
    expect(api.listExerciseSlots(upper.id)).toHaveLength(3);
    await press("Undo");
    expect(names()).toEqual(["Bench Press", "Fly", "Pec Deck"]);
  });

  it("asks first with sets logged, and says how many go", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    const set = { setType: "working", measure: "reps", amount: 6, loadKg: kg(80), rir: 2 } as const;
    api.recordSetLog(session.exercises[0].id, set);
    api.recordSetLog(session.exercises[0].id, set);
    await openAt(api, `/sessions/${session.id}`);
    await remove("Bench Press");
    expect(screen.getByText("2 sets are deleted with it.")).toBeTruthy();
    expect(api.getSession(session.id)!.exercises).toHaveLength(3);
    await press("Keep Bench Press");
    expect(screen.queryByText("2 sets are deleted with it.")).toBeNull();
    expect(api.getSession(session.id)!.exercises[0].setLogs).toHaveLength(2);
    await remove("Bench Press");
    await press("Remove Bench Press");
    expect(names()).toEqual(["Fly", "Pec Deck"]);
    await press("Undo");
    await showAllSets();
    expect(screen.getAllByTestId("set-log")).toHaveLength(2);
  });

  it("leaves a single Exercise of a Superset left with one, and Undo makes it a Superset again", async () => {
    const { api, upper } = setup();
    const [bench, fly] = api.listExerciseSlots(upper.id);
    api.groupSuperset(upper.id, [bench.id, fly.id]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await remove("Fly");
    expect(screen.queryByTestId("superset")).toBeNull();
    await press("Undo");
    expect(screen.getByTestId("superset")).toBeTruthy();
  });

  it("removes a skipped Exercise too, from its line, asking first where it has sets", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[1].id, { setType: "working", measure: "reps", amount: 6, loadKg: kg(20), rir: 2 });
    api.skipSessionExercise(session.exercises[1].id);
    api.skipSessionExercise(session.exercises[2].id);
    await openAt(api, `/sessions/${session.id}`);
    await remove("Pec Deck");
    expect(textOf("not-performed-name")).toEqual(["Fly"]);
    await remove("Fly");
    expect(screen.getByText("1 set is deleted with it.")).toBeTruthy();
    await press("Remove Fly");
    expect(screen.queryAllByTestId("not-performed")).toHaveLength(0);
    await press("Undo");
    expect(textOf("not-performed-name")).toEqual(["Fly"]);
    expect(api.getSession(session.id)!.exercises.map((e) => e.status)).toEqual(["active", "skipped"]);
  });

  it("says No Exercises yet once the only one is gone", async () => {
    const { api } = setup();
    const session = api.startSession();
    api.addSessionExercise(session.id, "Fly");
    await openAt(api, `/sessions/${session.id}`);
    await remove("Fly");
    expect(screen.getByText("No Exercises yet.")).toBeTruthy();
  });

  it("is not offered once the Session is finished", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.finishSession(session.id);
    await openAt(api, `/sessions/${session.id}`);
    expect(await offers("Remove", "Bench Press")).toBe(false);
  });
});
