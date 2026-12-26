import { Stack } from "expo-router";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { EquipmentCategory, LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import { kg } from "../src/domain/units";
import { chooseExercise, offers } from "./support/set-table";
import { showAllSets, WholePlanRoute } from "./support/whole-plan";

jest.setTimeout(60000);

const exercise = (
  name: string,
  equipmentCategories: EquipmentCategory[],
  loadType: LoadType = "external",
  equipment?: string,
): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment: equipment ?? equipmentCategories[0] ?? null,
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
  await renderRouter({ _layout: Layout, "sessions/[id]/index": WholePlanRoute }, { initialUrl: `/sessions/${sessionId}` });
  await showAllSets();
};

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const texts = (testID: string) => screen.queryAllByTestId(testID).map((e) => e.props.accessibilityLabel as string);

describe("plate calculator in a Session", () => {
  it("opens from a barbell set and shows the plates per side for the entered load", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    expect(screen.queryByText(/per side/)).toBeNull();

    await chooseExercise("Plates", "Back Squat");
    expect(screen.getByText("Enter a load to see the plates.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Back Squat"), "100");
    expect(screen.getByLabelText("100 kg: 25 + 15 kg per side")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Back Squat"), "20");
    expect(screen.getByLabelText("20 kg: Bar only")).toBeTruthy();
  });

  it("says when the exact load can't be built, with the nearest loads below and above", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    await chooseExercise("Plates", "Back Squat");

    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Back Squat"), "61");
    expect(screen.getByText("Can't make 61 kg exactly.")).toBeTruthy();
    expect(screen.getByLabelText("Nearest below 60 kg: 20 kg per side")).toBeTruthy();
    expect(screen.getByLabelText("Nearest above 62.5 kg: 20 + 1.25 kg per side")).toBeTruthy();

    // Lighter than the bar: nothing below.
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Back Squat"), "15");
    expect(screen.getByText("Nothing lighter: the bar weighs 20 kg.")).toBeTruthy();
    expect(screen.getByLabelText("Nearest above 20 kg: Bar only")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Back Squat"), "400");
    expect(screen.getByText("Nothing heavier with your plates.")).toBeTruthy();
  });

  it("reads in lb for a load typed in lb, with plates stored in kg", async () => {
    const { api, session } = setup("lb");
    await openSession(api, session.id);
    await chooseExercise("Plates", "Back Squat");
    await fireEvent.changeText(screen.getByLabelText("Load (lb) set 1 Back Squat"), "225");
    expect(screen.getByText("Can't make 225 lb exactly.")).toBeTruthy();
    expect(screen.getByLabelText("Nearest below 220.5 lb: 55.12 + 33.07 lb per side")).toBeTruthy();
  });

  it("is offered for barbell Exercises only", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    expect(await offers("Plates", "Back Squat")).toBe(true);
    expect(await offers("Plates", "Goblet Squat")).toBe(false);
    expect(await offers("Plates", "Plank")).toBe(false);
  });
});

describe("warm-up generator in a Session", () => {
  it("suggests a ramp to the working load and leads through it one by one", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    await chooseExercise("Warm-up", "Back Squat");
    expect(screen.getByText("Enter the working load to see warm-ups.")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Back Squat"), "140");
    expect(texts("warm-up-suggestion")).toEqual(["20 kg × 10 reps", "70 kg × 5 reps", "97.5 kg × 3 reps", "120 kg × 1 rep"]);

    await press("Add warm-ups Back Squat");
    expect(api.getUnfinishedSession()!.exercises[0].setLogs).toEqual([]);
    for (const n of [1, 2, 3, 4]) await press(`Log set ${n} Back Squat`);
    const logs = api.getUnfinishedSession()!.exercises[0].setLogs;
    expect(logs.map((l) => [l.setType, l.loadKg, l.amount, l.rir])).toEqual([
      ["warm-up", 20, 10, null],
      ["warm-up", 70, 5, null],
      ["warm-up", 97.5, 3, null],
      ["warm-up", 120, 1, null],
    ]);
    expect(screen.getByLabelText("Logged set 1 Back Squat: 20 kg × 10 reps · warm-up")).toBeTruthy();
    expect(screen.getByLabelText("Logged set 4 Back Squat: 120 kg × 1 reps · warm-up")).toBeTruthy();
    // Once a Hard Set is logged there is nothing left to warm up for.
    expect(await offers("Warm-up", "Back Squat")).toBe(true);
    await fireEvent.changeText(screen.getByLabelText("Reps set 5 Back Squat"), "5");
    await press("Log set 5 Back Squat");
    expect(await offers("Warm-up", "Back Squat")).toBe(false);
  });

  it("starts from the Exercise Slot's target load before one is typed", async () => {
    const api = createAppDataApi(openTestDatabase(), [exercise("Back Squat", ["barbell"])]);
    api.createGymProfile(presetSettings("commercial"));
    const program = api.createProgram({ name: "P", goalProfile: "Strength" });
    const template = api.addWorkoutTemplate(program.id, "Legs");
    const slot = api.addExerciseSlot(template.id, "Back_Squat");
    api.updateSetPrescription(slot.id, { ...slot, loadKg: kg(60) });
    const session = api.startSession({ workoutTemplateId: template.id });
    await openSession(api, session.id);
    await chooseExercise("Warm-up", "Back Squat");
    expect(texts("warm-up-suggestion")).toEqual(["20 kg × 10 reps", "30 kg × 5 reps", "42.5 kg × 3 reps", "50 kg × 1 rep"]);
  });

  it("suggests dumbbell warm-ups from the dumbbells the Gym Profile has, and none for a time-held Exercise", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Goblet Squat"), "40");
    await chooseExercise("Warm-up", "Goblet Squat");
    expect(texts("warm-up-suggestion")).toEqual(["20 kg × 5 reps", "27.5 kg × 3 reps", "35 kg × 1 rep"]);
    expect(await offers("Warm-up", "Plank")).toBe(false);
  });

  it("says when no warm-up sets fit the load", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    await chooseExercise("Warm-up", "Back Squat");
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Back Squat"), "20");
    expect(screen.getByText("No warm-up sets suggested for this load.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add warm-ups Back Squat" })).toBeNull();
  });
});

describe("warm-ups against the number the Session shows", () => {
  it("offers no empty bar reading 44.1 lb under 44.097 lb typed", async () => {
    const { api, session } = setup("lb");
    await openSession(api, session.id);
    await chooseExercise("Warm-up", "Back Squat");
    await fireEvent.changeText(screen.getByLabelText("Load (lb) set 1 Back Squat"), "44.097");
    expect(screen.getByText("No warm-up sets suggested for this load.")).toBeTruthy();
  });

  it("offers no 20 kg empty bar for a prescription that reads 20 kg", async () => {
    const { api } = setup();
    const program = api.createProgram({ name: "P", goalProfile: "Strength" });
    const template = api.addWorkoutTemplate(program.id, "Legs");
    const slot = api.addExerciseSlot(template.id, "Back_Squat");
    api.updateSetPrescription(slot.id, { ...slot, loadKg: kg(44.2 / 2.2046226218) });
    api.discardSession(api.getUnfinishedSession()!.id);
    const session = api.startSession({ workoutTemplateId: template.id });
    await openSession(api, session.id);
    await chooseExercise("Warm-up", "Back Squat");
    expect(screen.getByText("No warm-up sets suggested for this load.")).toBeTruthy();
  });
});

describe("demo sheet in a Session", () => {
  it("opens mid-Session over the Exercise's cues and instructions, and closing returns to the same set", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Back Squat"), "62.5");
    await fireEvent.changeText(screen.getByLabelText("Reps set 1 Back Squat"), "8");
    await press("Options set 1 Back Squat");
    await fireEvent.press(screen.getByRole("radio", { name: "Drop set 1 Back Squat" }));
    await press("Done set 1 Back Squat");
    await press("Log set 1 Back Squat");
    await fireEvent.changeText(screen.getByLabelText("Reps set 2 Back Squat"), "6");
    expect(screen.queryByText("Chest up on the Back Squat")).toBeNull();

    await chooseExercise("How to", "Back Squat");
    expect(screen.getByText("Chest up on the Back Squat")).toBeTruthy();
    expect(screen.queryByTestId("instruction-step")).toBeNull();
    await press("How to, step by step");
    const steps = screen.getAllByTestId("instruction-step");
    expect(steps[0]).toHaveTextContent("1Set up for the Back Squat.", { exact: true });
    expect(steps[1]).toHaveTextContent("2Brace and lift.", { exact: true });
    await press("Back to the cues");
    expect(screen.getByText("Chest up on the Back Squat")).toBeTruthy();

    await press("Close demo Back Squat");
    expect(screen.queryByText("Chest up on the Back Squat")).toBeNull();
    // The Session is where it was: the logged set, and the row of the next one with its typed values.
    expect(screen.getByLabelText("Logged set 1 Back Squat: 62.5 kg × 8 reps · drop")).toBeTruthy();
    expect(screen.getByLabelText("Load (kg) set 2 Back Squat")).toHaveDisplayValue("62.5");
    expect(screen.getByLabelText("Reps set 2 Back Squat")).toHaveDisplayValue("6");
    expect(api.getUnfinishedSession()!.exercises[0].setLogs).toHaveLength(1);
  });

  it("is available for every Exercise", async () => {
    const { api, session } = setup();
    await openSession(api, session.id);
    for (const name of ["Back Squat", "Goblet Squat", "Plank"]) expect(await offers("How to", name)).toBe(true);
  });
});

/** A Session from a Workout Template whose only Exercise Slot has a 60 kg prescription, at a Gym Profile with `equipment`. */
const prescribed = async (
  name: string,
  categories: EquipmentCategory[],
  options: { unit?: "kg" | "lb"; equipment?: string[]; loadType?: LoadType; listedAs?: string } = {},
) => {
  const api = createAppDataApi(openTestDatabase(), [exercise(name, categories, options.loadType ?? "external", options.listedAs)]);
  api.setWeightUnit(options.unit ?? "kg");
  const settings = presetSettings("commercial");
  api.createGymProfile({ ...settings, equipment: options.equipment ?? settings.equipment });
  const program = api.createProgram({ name: "P", goalProfile: "Strength" });
  const template = api.addWorkoutTemplate(program.id, "Day");
  const slot = api.addExerciseSlot(template.id, name.replaceAll(" ", "_"));
  api.updateSetPrescription(slot.id, { ...slot, loadKg: kg(60) });
  const session = api.startSession({ workoutTemplateId: template.id });
  await openSession(api, session.id);
  return api;
};

describe("helpers' target load on the card", () => {
  it("plates start from the Set Prescription while the field is blank, in kg and lb, and a typed load wins", async () => {
    await prescribed("Back Squat", ["barbell"]);
    await chooseExercise("Plates", "Back Squat");
    expect(screen.getByLabelText("60 kg: 20 kg per side")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Back Squat"), "100");
    expect(screen.getByLabelText("100 kg: 25 + 15 kg per side")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Back Squat"), "");
    expect(screen.getByLabelText("60 kg: 20 kg per side")).toBeTruthy();
  });

  it("reads the prescription in lb as the card shows it", async () => {
    await prescribed("Back Squat", ["barbell"], { unit: "lb" });
    await chooseExercise("Plates", "Back Squat");
    expect(screen.getByLabelText("132.3 lb: 44.09 lb per side")).toBeTruthy();
  });

  it("treats an entered 0 as the load, for plates and warm-ups, with or without a prescription", async () => {
    await prescribed("Back Squat", ["barbell"]);
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Back Squat"), "0");
    await chooseExercise("Plates", "Back Squat");
    expect(screen.getByText("Can't make 0 kg exactly.")).toBeTruthy();
    expect(screen.getByText("Nothing lighter: the bar weighs 20 kg.")).toBeTruthy();
    await chooseExercise("Warm-up", "Back Squat");
    expect(screen.getByText("No warm-up sets suggested for this load.")).toBeTruthy();
    expect(screen.queryByTestId("warm-up-suggestion")).toBeNull();
  });

  it("does not fall back to the prescription for input that is not a load", async () => {
    await prescribed("Back Squat", ["barbell"]);
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Back Squat"), "abc");
    await chooseExercise("Plates", "Back Squat");
    expect(screen.getByText("That isn't a load: enter 0 or more")).toBeTruthy();
    await chooseExercise("Warm-up", "Back Squat");
    expect(screen.getByText("That isn't a load: enter 0 or more")).toBeTruthy();
    expect(screen.queryByTestId("warm-up-suggestion")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add warm-ups Back Squat" })).toBeNull();
  });

  it("shows the typed number and never a neighbouring tenth as exact (71.6 lb is not 71.7 lb)", async () => {
    const { api, session } = setup("lb");
    await openSession(api, session.id);
    await chooseExercise("Plates", "Back Squat");
    await fireEvent.changeText(screen.getByLabelText("Load (lb) set 1 Back Squat"), "71.6");
    expect(screen.getByText("Can't make 71.6 lb exactly.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Load (lb) set 1 Back Squat"), "19.99");
    expect(screen.getByText("Can't make 19.99 lb exactly.")).toBeTruthy();
  });
});

describe("helpers and the Equipment an Exercise needs", () => {
  it("offers no plates for a barbell Exercise at a Gym Profile with no bar, and still offers the demo", async () => {
    await prescribed("Back Squat", ["barbell"], { equipment: ["dumbbell", "body only"] });
    expect(await offers("Plates", "Back Squat")).toBe(false);
    expect(await offers("How to", "Back Squat")).toBe(true);
    await chooseExercise("Warm-up", "Back Squat");
    expect(screen.getByText("No warm-up sets suggested for this load.")).toBeTruthy();
  });

  it("offers plates and a ramp for an EZ-bar Exercise at a Gym Profile with an EZ bar and no straight bar", async () => {
    const commercialTags = presetSettings("commercial").equipment;
    await prescribed("EZ Curl", ["barbell"], { listedAs: "e-z curl bar", equipment: commercialTags.filter((t) => t !== "barbell") });
    await chooseExercise("Plates", "EZ Curl");
    expect(screen.getByLabelText("60 kg: 20 kg per side")).toBeTruthy();
    await chooseExercise("Warm-up", "EZ Curl");
    expect(texts("warm-up-suggestion")).toEqual(["20 kg × 10 reps", "30 kg × 5 reps", "42.5 kg × 3 reps", "50 kg × 1 rep"]);
  });

  it("offers no plates or ramp for an EZ-bar Exercise at a straight-bar-only profile", async () => {
    const commercialTags = presetSettings("commercial").equipment;
    await prescribed("EZ Curl", ["barbell"], {
      listedAs: "e-z curl bar",
      equipment: commercialTags.filter((t) => t !== "e-z curl bar" && t !== "barbell").concat("barbell"),
    });
    expect(await offers("Plates", "EZ Curl")).toBe(false);
    await chooseExercise("Warm-up", "EZ Curl");
    expect(screen.getByText("No warm-up sets suggested for this load.")).toBeTruthy();
  });

  it("offers no ramp when the Exercise's other Equipment is missing", async () => {
    const commercialTags = presetSettings("commercial").equipment;
    await prescribed("Banded Squat", ["barbell", "band"], { equipment: commercialTags.filter((t) => t !== "bands") });
    await chooseExercise("Warm-up", "Banded Squat");
    expect(screen.getByText("No warm-up sets suggested for this load.")).toBeTruthy();
  });

  it("offers plates for a loaded time-held barbell Exercise, but no warm-up", async () => {
    await prescribed("Hang Clean", ["barbell"], { loadType: "time" });
    expect(await offers("Plates", "Hang Clean")).toBe(true);
    expect(await offers("Warm-up", "Hang Clean")).toBe(false);
    await fireEvent.changeText(screen.getByLabelText("Load (kg) set 1 Hang Clean"), "100");
    await chooseExercise("Plates", "Hang Clean");
    expect(screen.getByLabelText("100 kg: 25 + 15 kg per side")).toBeTruthy();
  });
});
