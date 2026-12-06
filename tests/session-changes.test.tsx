import { Stack } from "expo-router";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import AddSessionExerciseRoute from "../app/sessions/[id]/add-exercise";
import SessionRoute from "../app/sessions/[id]/index";
import SwapSessionExerciseRoute from "../app/sessions/[id]/swap";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";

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
  return renderRouter(
    {
      _layout: Layout,
      "sessions/[id]/index": SessionRoute,
      "sessions/[id]/add-exercise": AddSessionExerciseRoute,
      "sessions/[id]/swap": SwapSessionExerciseRoute,
    },
    { initialUrl: url },
  );
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const names = () => screen.queryAllByTestId("session-exercise-name").map((e) => e.props.children as string);
const textOf = (testID: string) => screen.queryAllByTestId(testID).map((e) => e.props.children as string);

describe("changing the plan mid-Session", () => {
  it("swaps an Exercise for an Alternative mid-Session; sets already recorded stay with the original", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.recordSetLog(session.exercises[0].id, { setType: "working", amount: 6, loadKg: 80, rir: 2 });
    await openAt(api, `/sessions/${session.id}`);
    expect(names()).toEqual(["Bench Press", "Fly", "Pec Deck"]);

    await press("Swap Bench Press");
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
    expect(screen.getByText("Swapped out")).toBeTruthy();
    expect(textOf("not-performed-name")).toEqual(["Bench Press"]);
    expect(screen.getByTestId("not-performed-set-log")).toHaveTextContent("1. 80 kg × 6 reps · working · RIR 2");
    expect(screen.queryAllByTestId("set-log")).toHaveLength(0);

    await fireEvent.changeText(screen.getByLabelText("Load (kg) Dumbbell Press"), "30");
    await fireEvent.changeText(screen.getByLabelText("Reps Dumbbell Press"), "10");
    await press("Record set Dumbbell Press");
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
    await press("Swap Bench Press");
    expect(screen.queryByRole("button", { name: "Swap to Fly" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Swap to Dumbbell Press" })).toBeNull();
    expect(screen.getByText("No Alternatives for the active Gym Profile.")).toBeTruthy();
  });

  it("can also update the Workout Template, when the Exercise came from one", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    await press("Swap Bench Press");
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
    await press("Swap Fly");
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
    await press("Skip Fly");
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
    expect(screen.getByRole("button", { name: "Move up Bench Press" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move down Pec Deck" })).toBeDisabled();
    await press("Move down Bench Press");
    expect(names()).toEqual(["Fly", "Bench Press", "Pec Deck"]);
    await press("Move up Pec Deck");
    expect(names()).toEqual(["Fly", "Pec Deck", "Bench Press"]);
    await press("Skip Pec Deck");
    await press("Move up Bench Press");
    expect(names()).toEqual(["Bench Press", "Fly"]);
    expect(api.getSession(session.id)!.exercises.map((e) => e.exerciseId)).toEqual(["Bench_Press", "Pec_Deck", "Fly"]);
  });

  it("moves a Superset's Exercises within it, and the Superset as a block", async () => {
    const { api, upper } = setup();
    const [bench, fly] = api.listExerciseSlots(upper.id);
    api.groupSuperset(upper.id, [bench.id, fly.id]);
    const session = api.startSession({ workoutTemplateId: upper.id });
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.getByRole("button", { name: "Move up Bench Press" })).toBeDisabled();
    await press("Move down Bench Press");
    expect(screen.getByTestId("superset")).toHaveAccessibleName("Superset Fly + Bench Press");
    await press("Move Superset down Fly + Bench Press");
    expect(names()).toEqual(["Pec Deck", "Fly", "Bench Press"]);
  });

  it("changes nothing once the Session is finished", async () => {
    const { api, upper } = setup();
    const session = api.startSession({ workoutTemplateId: upper.id });
    api.finishSession(session.id);
    await openAt(api, `/sessions/${session.id}`);
    expect(screen.queryByRole("button", { name: "Swap Bench Press" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Skip Bench Press" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Move down Bench Press" })).toBeNull();
  });
});
