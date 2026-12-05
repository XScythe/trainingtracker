import { fireEvent, render, screen } from "@testing-library/react-native";
import EditProgramRoute from "../app/programs/[id]";
import EditWorkoutTemplateRoute from "../app/workout-templates/[id]";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import type { GoalProfile } from "../src/domain/program";

const mockRoute = { id: "" };
const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockRoute,
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
  useFocusEffect: () => undefined,
}));
jest.setTimeout(60000);

const exercise = (name: string, equipment: string, loadType: LoadType = "external"): BundledExercise => ({
  id: name.replaceAll(" ", "_"),
  name,
  equipment,
  level: null,
  category: "strength",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  instructions: ["Move."],
  movementPattern: "horizontal push",
  equipmentCategories: [],
  loadType,
  unilateral: false,
  cues: [],
});
const library = () => [
  exercise("Barbell Bench Press", "barbell"),
  exercise("Dumbbell Bench Press", "dumbbell"),
  exercise("Dumbbell Fly", "dumbbell"),
  exercise("Plank", "body only", "time"),
  exercise("Rowing Stationary", "machine", "distance"),
  exercise("Weighted Dip", "body only", "bodyweight"),
];

/** A Program with one Workout Template, on the screen that edits it, with Home dumbbells active. */
const setup = (goalProfile: GoalProfile = "Hypertrophy") => {
  const api = createAppDataApi(openTestDatabase(), library());
  api.createGymProfile(presetSettings("home-dumbbells"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile });
  const template = api.addWorkoutTemplate(program.id, "Upper A");
  mockRoute.id = template.id;
  return { api, program, template };
};
const renderWith = async (api: ReturnType<typeof setup>["api"], element: React.ReactElement) =>
  render(<AppDataProvider api={api}>{element}</AppDataProvider>);
const pickerNames = () => screen.getAllByTestId("picker-exercise").map((e) => e.props.accessibilityLabel as string);
/** Checks the Exercise Slots on screen, top to bottom, by the Exercise and Set Prescription each shows. */
const expectSlots = (rows: string[]) => {
  const names = screen.queryAllByTestId("exercise-slot-name");
  const summaries = screen.queryAllByTestId("exercise-slot-prescription");
  expect(names.map((n, i) => `${String(n.props.children)}: ${String(summaries[i].props.children)}`)).toEqual(rows);
};
const addSlot = async (name: string) => {
  await fireEvent.press(screen.getByRole("button", { name: "Add Exercise" }));
  await fireEvent.press(screen.getByRole("button", { name: `Add ${name}` }));
};

describe("Exercise picker", () => {
  it("offers what the active Gym Profile supports, everything with show all, and never Excluded Exercises", async () => {
    const { api } = setup();
    api.excludeExercise("Dumbbell_Fly");
    await renderWith(api, <EditWorkoutTemplateRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Add Exercise" }));
    expect(pickerNames()).toEqual(["Add Dumbbell Bench Press", "Add Plank", "Add Weighted Dip"]);
    await fireEvent(screen.getByLabelText("Show all exercises"), "valueChange", true);
    expect(pickerNames()).toEqual([
      "Add Barbell Bench Press",
      "Add Dumbbell Bench Press",
      "Add Plank",
      "Add Rowing Stationary",
      "Add Weighted Dip",
    ]);
    await fireEvent.changeText(screen.getByLabelText("Search exercises"), "bench");
    expect(pickerNames()).toEqual(["Add Barbell Bench Press", "Add Dumbbell Bench Press"]);
  });

  it("adds the picked Exercise as a slot with the Goal Profile's defaults, or closes on Cancel", async () => {
    const { api, template } = setup("Strength");
    await renderWith(api, <EditWorkoutTemplateRoute />);
    expect(screen.getByText("No Exercise Slots yet.")).toBeTruthy();
    await addSlot("Dumbbell Bench Press");
    // Strength, intermediate: 3-8 reps; rest 3-5 min, midpoint 4 min.
    expectSlots(["Dumbbell Bench Press: 3 × 3–8 reps · rest 4:00"]);
    await fireEvent.press(screen.getByRole("button", { name: "Add Exercise" }));
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
    expectSlots(["Dumbbell Bench Press: 3 × 3–8 reps · rest 4:00"]);
    expect(api.listExerciseSlots(template.id)).toHaveLength(1);
  });
});

describe("Workout Template editor", () => {
  it("reorders, duplicates and deletes Exercise Slots", async () => {
    const { api, template } = setup();
    await renderWith(api, <EditWorkoutTemplateRoute />);
    expect(screen.getByText("Upper A")).toBeTruthy();
    await addSlot("Dumbbell Bench Press");
    await addSlot("Plank");
    const bench = "Dumbbell Bench Press: 3 × 6–15 reps · rest 2:30";
    const plank = "Plank: 3 × 30–60 s · rest 2:30";
    expectSlots([bench, plank]);

    await fireEvent.press(screen.getByRole("button", { name: "Move down Dumbbell Bench Press" }));
    expectSlots([plank, bench]);
    await fireEvent.press(screen.getByRole("button", { name: "Move up Dumbbell Bench Press" }));
    expectSlots([bench, plank]);
    expect(screen.getByRole("button", { name: "Move up Dumbbell Bench Press", disabled: true })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Move down Plank", disabled: true })).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Duplicate Plank" }));
    expectSlots([bench, plank, plank]);
    await fireEvent.press(screen.getAllByRole("button", { name: "Delete Plank" })[0]);
    await fireEvent.press(screen.getByRole("button", { name: "Delete Dumbbell Bench Press" }));
    expectSlots([plank]);
    expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual(["Plank"]);
  });

  it("edits sets, rep range, target RIR, rest and load, in the user's unit and stored in kg", async () => {
    const { api, template } = setup();
    api.setWeightUnit("lb");
    api.addExerciseSlot(template.id, "Dumbbell_Bench_Press");
    await renderWith(api, <EditWorkoutTemplateRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Edit Dumbbell Bench Press" }));
    await fireEvent.changeText(screen.getByLabelText("Sets"), "4");
    await fireEvent.changeText(screen.getByLabelText("Min reps"), "8");
    await fireEvent.changeText(screen.getByLabelText("Max reps"), "12");
    await fireEvent.changeText(screen.getByLabelText("Target RIR"), "2");
    await fireEvent.changeText(screen.getByLabelText("Rest (seconds)"), "90");
    await fireEvent.changeText(screen.getByLabelText("Target load (lb)"), "135");
    await fireEvent.press(screen.getByRole("button", { name: "Save Set Prescription" }));
    expectSlots(["Dumbbell Bench Press: 4 × 8–12 reps · RIR 2 · rest 1:30 · 135 lb"]);
    const [slot] = api.listExerciseSlots(template.id);
    expect(slot).toMatchObject({ sets: 4, min: 8, max: 12, rir: 2, restSeconds: 90 });
    // 135 lb = 61.235 kg.
    expect(slot.loadKg).toBeCloseTo(61.235, 3);

    api.setWeightUnit("kg");
    await fireEvent.press(screen.getByRole("button", { name: "Edit Dumbbell Bench Press" }));
    expect(screen.getByLabelText("Target load (kg)").props.value).toBe("61.2");
  });

  it("blocks saving a minimum above the maximum and clears optional fields", async () => {
    const { api, template } = setup();
    const slot = api.addExerciseSlot(template.id, "Dumbbell_Bench_Press");
    api.updateSetPrescription(slot.id, { ...slot, rir: 1, loadKg: 20 });
    await renderWith(api, <EditWorkoutTemplateRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Edit Dumbbell Bench Press" }));
    await fireEvent.changeText(screen.getByLabelText("Min reps"), "16");
    expect(screen.getByText("min reps must not exceed max reps")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save Set Prescription", disabled: true })).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Min reps"), "10");
    await fireEvent.changeText(screen.getByLabelText("Target RIR"), "");
    await fireEvent.changeText(screen.getByLabelText("Target load (kg)"), "");
    await fireEvent.press(screen.getByRole("button", { name: "Save Set Prescription" }));
    expect(api.listExerciseSlots(template.id)[0]).toMatchObject({ min: 10, max: 15, rir: null, loadKg: null });
  });

  it("cancels an edit", async () => {
    const { api, template } = setup();
    api.addExerciseSlot(template.id, "Dumbbell_Bench_Press");
    await renderWith(api, <EditWorkoutTemplateRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Edit Dumbbell Bench Press" }));
    await fireEvent.changeText(screen.getByLabelText("Sets"), "");
    expect(screen.getByRole("button", { name: "Save Set Prescription", disabled: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
    expect(api.listExerciseSlots(template.id)[0].sets).toBe(3);
    expectSlots(["Dumbbell Bench Press: 3 × 6–15 reps · rest 2:30"]);
  });

  it("gives time-held Exercises seconds fields and distance Exercises km fields, without load", async () => {
    const { api, template } = setup();
    api.addExerciseSlot(template.id, "Plank");
    api.addExerciseSlot(template.id, "Rowing_Stationary");
    await renderWith(api, <EditWorkoutTemplateRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Edit Plank" }));
    expect(screen.getByLabelText("Min seconds")).toBeTruthy();
    expect(screen.queryByLabelText("Min reps")).toBeNull();
    expect(screen.queryByLabelText(/load/)).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Max seconds"), "45");
    await fireEvent.press(screen.getByRole("button", { name: "Save Set Prescription" }));

    await fireEvent.press(screen.getByRole("button", { name: "Edit Rowing Stationary" }));
    await fireEvent.changeText(screen.getByLabelText("Min km"), "0.5");
    await fireEvent.changeText(screen.getByLabelText("Max km"), "1.5");
    await fireEvent.press(screen.getByRole("button", { name: "Save Set Prescription" }));
    expectSlots(["Plank: 3 × 30–45 s · rest 2:30", "Rowing Stationary: 3 × 0.5–1.5 km · rest 2:30"]);
  });

  it("labels a bodyweight Exercise's load as added load", async () => {
    const { api, template } = setup();
    api.addExerciseSlot(template.id, "Weighted_Dip");
    await renderWith(api, <EditWorkoutTemplateRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Edit Weighted Dip" }));
    await fireEvent.changeText(screen.getByLabelText("Added load (kg)"), "10");
    await fireEvent.press(screen.getByRole("button", { name: "Save Set Prescription" }));
    expectSlots(["Weighted Dip: 3 × 6–15 reps · rest 2:30 · +10 kg"]);
    expect(api.listExerciseSlots(template.id)[0].loadKg).toBe(10);
  });

  it("reports an unknown Workout Template", async () => {
    setup();
    mockRoute.id = "nope";
    await renderWith(createAppDataApi(openTestDatabase(), []), <EditWorkoutTemplateRoute />);
    expect(screen.getByText("Workout Template not found.")).toBeTruthy();
  });

  it("opens from the Program editor", async () => {
    const { api, program, template } = setup();
    mockRoute.id = program.id;
    await renderWith(api, <EditProgramRoute />);
    await fireEvent.press(screen.getByRole("button", { name: "Exercises Upper A" }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/workout-templates/[id]", params: { id: template.id } });
  });
});
