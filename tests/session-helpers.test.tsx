import { Stack } from "expo-router";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import SessionRoute from "../app/sessions/[id]/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { EquipmentCategory, LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";

jest.setTimeout(60000);

const exercise = (name: string, equipmentCategories: EquipmentCategory[], loadType: LoadType = "external"): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: equipmentCategories[0] ?? null,
  level: null,
  category: "strength",
  primaryMuscles: ["quadriceps"],
  secondaryMuscles: [],
  instructions: [`Set up for the ${name}.`, "Brace and lift."],
  movementPattern: "squat",
  equipmentCategories,
  loadType,
  unilateral: false,
  cues: [`Chest up on the ${name}`],
});

/** A freestyle Session at a commercial gym with a barbell, a dumbbell and a time-held Exercise. */
const setup = (unit: "kg" | "lb" = "kg") => {
  const api = createAppDataApi(openTestDatabase(), [
    exercise("Back Squat", ["barbell"]),
    exercise("Goblet Squat", ["dumbbell"]),
    exercise("Plank", ["bodyweight"], "time"),
  ]);
  api.setWeightUnit(unit);
  api.createGymProfile(presetSettings("commercial"));
  const session = api.startSession();
  for (const id of ["Back_Squat", "Goblet_Squat", "Plank"]) api.addSessionExercise(session.id, id);
  return { api, session };
};

const openSession = async (api: AppDataApi, sessionId: string) => {
  const Layout = () => (
    <AppDataProvider api={api}>
      <Stack />
    </AppDataProvider>
  );
  return renderRouter({ _layout: Layout, "sessions/[id]/index": SessionRoute }, { initialUrl: `/sessions/${sessionId}` });
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const texts = (testID: string) => screen.queryAllByTestId(testID).map((e) => e.props.children as string);

describe("plate calculator in a Session", () => {
  it("opens from a barbell set and shows the plates per side for the entered load", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    expect(screen.queryByText(/per side/)).toBeNull();

    await press("Plates Back Squat");
    expect(screen.getByText("Enter a load to see the plates.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Load (kg) Back Squat"), "100");
    expect(screen.getByText("100 kg: 25 + 15 kg per side")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Load (kg) Back Squat"), "20");
    expect(screen.getByText("20 kg: Bar only")).toBeTruthy();
  });

  it("says when the exact load can't be built, with the nearest loads below and above", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    await press("Plates Back Squat");

    await fireEvent.changeText(screen.getByLabelText("Load (kg) Back Squat"), "61");
    expect(screen.getByText("Can't make 61 kg exactly.")).toBeTruthy();
    expect(screen.getByText("Nearest below 60 kg: 20 kg per side")).toBeTruthy();
    expect(screen.getByText("Nearest above 62.5 kg: 20 + 1.25 kg per side")).toBeTruthy();

    // Lighter than the bar: nothing below.
    await fireEvent.changeText(screen.getByLabelText("Load (kg) Back Squat"), "15");
    expect(screen.getByText("Nothing lighter: the bar weighs 20 kg.")).toBeTruthy();
    expect(screen.getByText("Nearest above 20 kg: Bar only")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Load (kg) Back Squat"), "400");
    expect(screen.getByText("Nothing heavier with your plates.")).toBeTruthy();
  });

  it("reads in lb for a load typed in lb, with plates stored in kg", async () => {
    const { api, session } = setup("lb");
    await openSession(api, session.id);
    await press("Plates Back Squat");
    await fireEvent.changeText(screen.getByLabelText("Load (lb) Back Squat"), "225");
    expect(screen.getByText("Can't make 225 lb exactly.")).toBeTruthy();
    expect(screen.getByText("Nearest below 220.5 lb: 55.12 + 33.07 lb per side")).toBeTruthy();
  });

  it("is offered for barbell Exercises only", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    expect(screen.getAllByRole("button", { name: /^Plates / })).toHaveLength(1);
  });
});

describe("warm-up generator in a Session", () => {
  it("suggests a ramp to the working load and inserts it as warm-up Set Logs", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    await press("Warm-up Back Squat");
    expect(screen.getByText("Enter the working load to see warm-ups.")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Load (kg) Back Squat"), "140");
    expect(texts("warm-up-suggestion")).toEqual(["20 kg × 10 reps", "70 kg × 5 reps", "97.5 kg × 3 reps", "120 kg × 1 rep"]);

    await press("Insert warm-ups Back Squat");
    const logs = api.getUnfinishedSession()!.exercises[0].setLogs;
    expect(logs.map((l) => [l.setType, l.loadKg, l.amount, l.rir])).toEqual([
      ["warm-up", 20, 10, null],
      ["warm-up", 70, 5, null],
      ["warm-up", 97.5, 3, null],
      ["warm-up", 120, 1, null],
    ]);
    expect(screen.getByText("1. 20 kg × 10 reps · warm-up")).toBeTruthy();
    expect(screen.getByText("4. 120 kg × 1 reps · warm-up")).toBeTruthy();
    // Once sets are logged the warm-ups would land after them, so they are no longer offered.
    expect(screen.queryByRole("button", { name: "Warm-up Back Squat" })).toBeNull();
  });

  it("starts from the Exercise Slot's target load before one is typed", async () => {
    const api = createAppDataApi(openTestDatabase(), [exercise("Back Squat", ["barbell"])]);
    api.createGymProfile(presetSettings("commercial"));
    const program = api.createProgram({ name: "P", goalProfile: "Strength" });
    const template = api.addWorkoutTemplate(program.id, "Legs");
    const slot = api.addExerciseSlot(template.id, "Back_Squat");
    api.updateSetPrescription(slot.id, { ...slot, loadKg: 60 });
    const session = api.startSession({ workoutTemplateId: template.id });
    await openSession(api, session.id);
    await press("Warm-up Back Squat");
    expect(texts("warm-up-suggestion")).toEqual(["20 kg × 10 reps", "30 kg × 5 reps", "42.5 kg × 3 reps", "50 kg × 1 rep"]);
  });

  it("suggests dumbbell warm-ups from the dumbbells the Gym Profile has, and none for a time-held Exercise", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    await fireEvent.changeText(screen.getByLabelText("Load (kg) Goblet Squat"), "40");
    await press("Warm-up Goblet Squat");
    expect(texts("warm-up-suggestion")).toEqual(["20 kg × 5 reps", "27.5 kg × 3 reps", "35 kg × 1 rep"]);
    expect(screen.queryByRole("button", { name: "Warm-up Plank" })).toBeNull();
  });

  it("says when no warm-up sets fit the load", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    await press("Warm-up Back Squat");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) Back Squat"), "20");
    expect(screen.getByText("No warm-up sets suggested for this load.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Insert warm-ups Back Squat" })).toBeNull();
  });
});

describe("demo sheet in a Session", () => {
  it("opens mid-Session over the Exercise's cues and instructions, and closing returns to the same set", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    await fireEvent.changeText(screen.getByLabelText("Load (kg) Back Squat"), "62.5");
    await fireEvent.changeText(screen.getByLabelText("Reps Back Squat"), "8");
    await fireEvent.press(screen.getByRole("radio", { name: "Drop Back Squat" }));
    await press("Record set Back Squat");
    await fireEvent.changeText(screen.getByLabelText("Reps Back Squat"), "6");
    expect(screen.queryByText("• Chest up on the Back Squat")).toBeNull();

    await press("Demo Back Squat");
    expect(screen.getByText("• Chest up on the Back Squat")).toBeTruthy();
    expect(screen.getByText("1. Set up for the Back Squat.")).toBeTruthy();
    expect(screen.getByText("2. Brace and lift.")).toBeTruthy();

    await press("Close demo Back Squat");
    expect(screen.queryByText("• Chest up on the Back Squat")).toBeNull();
    // The Session is where it was: the logged set, and the entry for the next one with its typed values.
    expect(screen.getByText("1. 62.5 kg × 8 reps · drop")).toBeTruthy();
    expect(screen.getByLabelText("Load (kg) Back Squat")).toHaveDisplayValue("62.5");
    expect(screen.getByLabelText("Reps Back Squat")).toHaveDisplayValue("6");
    expect(api.getUnfinishedSession()!.exercises[0].setLogs).toHaveLength(1);
  });

  it("is available for every Exercise", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    expect(screen.getAllByRole("button", { name: /^Demo / })).toHaveLength(3);
  });
});
