import { Stack } from "expo-router";
import { measured } from "../src/domain/set-prescription";
import { act, fireEvent, renderRouter, screen, testRouter } from "expo-router/testing-library";
import { BackHandler } from "react-native";
import EditProgramRoute from "../app/programs/[id]";
import AddExerciseRoute from "../app/workout-templates/[id]/add-exercise";
import EditWorkoutTemplateRoute from "../app/workout-templates/[id]/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { LOAD_TYPES, type LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import type { GoalProfile } from "../src/domain/program";
import { kg } from "../src/domain/units";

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

/** A Program with one Workout Template, with Home dumbbells active. */
const setup = (goalProfile: GoalProfile = "Hypertrophy", exercises = library()) => {
  const api = createAppDataApi(openTestDatabase(), exercises);
  api.createGymProfile(presetSettings("home-dumbbells"));
  const program = api.createProgram({ name: "Upper Lower", goalProfile });
  const template = api.addWorkoutTemplate(program.id, "Upper A");
  return { api, program, template };
};

/** The app's real routes under a Stack, opened at `url`, so navigation and Back behave as on the phone. */
const openAt = async (api: AppDataApi, url: string) => {
  const Layout = () => (
    <AppDataProvider api={api}>
      <Stack />
    </AppDataProvider>
  );
  return renderRouter(
    {
      _layout: Layout,
      "programs/[id]": EditProgramRoute,
      "workout-templates/[id]/index": EditWorkoutTemplateRoute,
      "workout-templates/[id]/add-exercise": AddExerciseRoute,
    },
    { initialUrl: url },
  );
};
/** Opens the Workout Template from its Program, as the user does, so Back has somewhere to leave to. */
const openTemplate = async (api: AppDataApi, programId: string, templateName = "Upper A") => {
  await openAt(api, `/programs/${programId}`);
  await fireEvent.press(screen.getByRole("button", { name: `Exercises ${templateName}` }));
};

/** Checks that `elements` show `texts`, in order and nothing else. */
const expectTexts = (elements: ReturnType<typeof screen.queryAllByTestId>, texts: string[]) => {
  expect(elements).toHaveLength(texts.length);
  for (const [i, text] of texts.entries()) expect(elements[i]).toHaveTextContent(text, { exact: true });
};
const expectPicker = (names: string[]) => {
  const items = screen.queryAllByTestId("picker-exercise");
  expect(items).toHaveLength(names.length);
  for (const [i, name] of names.entries()) expect(items[i]).toHaveAccessibleName(name);
};
/** Checks the Exercise Slots on screen, top to bottom, by the Exercise and Set Prescription each shows. */
const expectSlots = (rows: string[]) => {
  expectTexts(
    screen.queryAllByTestId("exercise-slot-name"),
    rows.map((r) => r.split(": ")[0]),
  );
  expectTexts(
    screen.queryAllByTestId("exercise-slot-prescription"),
    rows.map((r) => r.split(": ")[1]),
  );
};
const addSlot = async (name: string) => {
  await fireEvent.press(screen.getByRole("button", { name: "Add Exercise" }));
  await fireEvent.press(screen.getByRole("button", { name: `Add ${name}` }));
};

type BackListener = Parameters<typeof BackHandler.addEventListener>[1];
/** Presses Android's system Back: the listeners registered last run first, until one handles it. */
const pressSystemBack = (listeners: BackListener[]) => {
  for (const listener of listeners.toReversed()) if (listener({ type: "hardwareBackPress", timeStamp: Date.now() })) return;
  throw new Error("nothing handled system Back");
};

describe("Exercise picker", () => {
  it("offers what the active Gym Profile supports, everything with show all, and never Excluded Exercises", async () => {
    const { api, template } = setup();
    api.excludeExercise("Dumbbell_Fly");
    await openAt(api, `/workout-templates/${template.id}`);
    await fireEvent.press(screen.getByRole("button", { name: "Add Exercise" }));
    expect(screen).toHavePathname(`/workout-templates/${template.id}/add-exercise`);
    expectPicker(["Add Dumbbell Bench Press", "Add Plank", "Add Weighted Dip"]);
    await fireEvent.press(screen.getByText(/^Show all exercises \(not just/));
    expectPicker(["Add Barbell Bench Press", "Add Dumbbell Bench Press", "Add Plank", "Add Rowing Stationary", "Add Weighted Dip"]);
    await fireEvent.changeText(screen.getByLabelText("Search exercises"), "bench");
    expectPicker(["Add Barbell Bench Press", "Add Dumbbell Bench Press"]);
  });

  it("adds the picked Exercise as a slot with the Goal Profile's defaults, or closes on Cancel", async () => {
    const { api, program, template } = setup("Strength");
    await openTemplate(api, program.id);
    expect(screen.getByText("No Exercise Slots yet.")).toBeTruthy();
    await addSlot("Dumbbell Bench Press");
    expect(screen).toHavePathname(`/workout-templates/${template.id}`);
    // Strength, intermediate: 3-8 reps; rest 3-5 min, midpoint 4 min.
    expectSlots(["Dumbbell Bench Press: 3 × 3–8 reps · rest 4:00"]);
    await fireEvent.press(screen.getByRole("button", { name: "Add Exercise" }));
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
    expect(screen).toHavePathname(`/workout-templates/${template.id}`);
    expectSlots(["Dumbbell Bench Press: 3 × 3–8 reps · rest 4:00"]);
    expect(api.listExerciseSlots(template.id)).toHaveLength(1);
  });

  it("closes on the stack's Back, as Cancel does, and the template's Back then leaves to the Program", async () => {
    const { api, program, template } = setup();
    await openTemplate(api, program.id);
    await fireEvent.press(screen.getByRole("button", { name: "Add Exercise" }));
    await testRouter.back(`/workout-templates/${template.id}`);
    expect(screen.queryByTestId("picker-exercise")).toBeNull();
    expect(screen.getByText("No Exercise Slots yet.")).toBeTruthy();
    await addSlot("Plank");
    expectSlots(["Plank: 3 × 30–60 s · rest 2:30"]);
    await testRouter.back(`/programs/${program.id}`);
  });

  it("closes on Android's system Back, as Cancel does, without adding a slot", async () => {
    // React Navigation listens for system Back through BackHandler; record its listeners to press it.
    const listeners: BackListener[] = [];
    jest.spyOn(BackHandler, "addEventListener").mockImplementation((_event, listener) => {
      listeners.push(listener);
      return { remove: () => void listeners.splice(listeners.indexOf(listener), 1) };
    });
    const { api, program, template } = setup();
    await openTemplate(api, program.id);
    await fireEvent.press(screen.getByRole("button", { name: "Add Exercise" }));
    await fireEvent.changeText(screen.getByLabelText("Search exercises"), "plank");
    await act(async () => pressSystemBack(listeners));
    expect(screen).toHavePathname(`/workout-templates/${template.id}`);
    expect(screen.queryByTestId("picker-exercise")).toBeNull();
    expect(api.listExerciseSlots(template.id)).toEqual([]);
    await act(async () => pressSystemBack(listeners));
    expect(screen).toHavePathname(`/programs/${program.id}`);
  });
});

describe("Workout Template editor", () => {
  it("reorders, duplicates and deletes Exercise Slots", async () => {
    const { api, program, template } = setup();
    await openTemplate(api, program.id);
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
    await openAt(api, `/workout-templates/${template.id}`);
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
    expect(screen.getByLabelText("Target load (kg)")).toHaveDisplayValue("61.2");
  });

  it("blocks saving a minimum above the maximum and clears optional fields", async () => {
    const { api, template } = setup();
    const slot = api.addExerciseSlot(template.id, "Dumbbell_Bench_Press");
    api.updateSetPrescription(slot.id, { ...slot, rir: 1, loadKg: kg(20) });
    await openAt(api, `/workout-templates/${template.id}`);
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
    await openAt(api, `/workout-templates/${template.id}`);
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
    await openAt(api, `/workout-templates/${template.id}`);
    await fireEvent.press(screen.getByRole("button", { name: "Edit Plank" }));
    expect(screen.getByLabelText("Min seconds")).toBeTruthy();
    expect(screen.queryByLabelText("Min reps")).toBeNull();
    expect(screen.queryByLabelText(/load|Assistance/)).toBeNull();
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
    await openAt(api, `/workout-templates/${template.id}`);
    await fireEvent.press(screen.getByRole("button", { name: "Edit Weighted Dip" }));
    await fireEvent.changeText(screen.getByLabelText("Added load (kg)"), "10");
    await fireEvent.press(screen.getByRole("button", { name: "Save Set Prescription" }));
    expectSlots(["Weighted Dip: 3 × 6–15 reps · rest 2:30 · +10 kg"]);
    expect(api.listExerciseSlots(template.id)[0].loadKg).toBe(10);
  });

  it("keeps showing and editing a slot's saved load when its Exercise is gone from the library", async () => {
    const db = openTestDatabase();
    const before = createAppDataApi(db, [exercise("Weighted Dip", "body only", "bodyweight")]);
    const template = before.addWorkoutTemplate(before.createProgram({ name: "P", goalProfile: "Hypertrophy" }).id, "Upper A");
    const slot = before.addExerciseSlot(template.id, "Weighted_Dip");
    before.updateSetPrescription(slot.id, { ...slot, loadKg: kg(12.5) });
    await openAt(createAppDataApi(db, []), `/workout-templates/${template.id}`);
    expectSlots(["Weighted_Dip: 3 × 6–15 reps · rest 2:30 · +12.5 kg"]);
    expect(screen.queryByText(/Load Type changed/)).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Edit Weighted_Dip" }));
    expect(screen.getByLabelText("Added load (kg)")).toHaveDisplayValue("12.5");
  });

  it("reports an unknown Workout Template", async () => {
    await openAt(createAppDataApi(openTestDatabase(), []), "/workout-templates/nope");
    expect(screen.getByText("Workout Template not found.")).toBeTruthy();
  });

  it("opens from the Program editor", async () => {
    const { api, program, template } = setup();
    await openTemplate(api, program.id);
    expect(screen).toHavePathname(`/workout-templates/${template.id}`);
    expect(screen.getByText("No Exercise Slots yet.")).toBeTruthy();
  });
});

const MEASURE_UNIT = { reps: "reps", seconds: "s", km: "km" } as const;
const measureOf = (loadType: LoadType) => (loadType === "time" ? "seconds" : loadType === "distance" ? "km" : "reps");
const LOAD_FIELD: Partial<Record<LoadType, string>> = { external: "Target load", bodyweight: "Added load", assisted: "Assistance" };
/** Hypertrophy, intermediate defaults: 6-15 reps, and the editorial 30-60 s and 1-2 km. */
const DEFAULT_RANGE = { reps: "6–15", seconds: "30–60", km: "1–2" } as const;

/** Checks the form's fields whose label matches `label`: their labels and values, in order. */
const expectFields = (label: RegExp, names: string[], values: string[]) => {
  const fields = screen.queryAllByLabelText(label);
  expect(fields).toHaveLength(names.length);
  for (const [i, field] of fields.entries()) {
    expect(field).toHaveAccessibleName(names[i]);
    expect(field).toHaveDisplayValue(values[i]);
  }
};

describe("an Exercise Slot whose Exercise changes Load Type", () => {
  const transitions = LOAD_TYPES.flatMap((from) => LOAD_TYPES.filter((to) => to !== from).map((to) => [from, to] as const));

  it.each(transitions)("%s to %s: shows and edits the targets in the new Load Type's terms", async (from, to) => {
    const { api, template } = setup("Hypertrophy", [exercise("Sled", "machine", from)]);
    const slot = api.addExerciseSlot(template.id, "Sled");
    const fromMeasure = measureOf(from);
    const toMeasure = measureOf(to);
    api.updateSetPrescription(slot.id, {
      sets: 5,
      ...measured(fromMeasure, { min: 20, max: 25 }),
      rir: 1,
      restSeconds: 200,
      loadKg: fromMeasure === "reps" ? kg(40) : null,
    });
    const metadata = api.getExercise("Sled")!;
    api.updateExercise("Sled", { ...metadata, loadType: to });
    await openAt(api, `/workout-templates/${template.id}`);

    const range = fromMeasure === toMeasure ? "20–25" : DEFAULT_RANGE[toMeasure];
    expectSlots([`Sled: 5 × ${range} ${MEASURE_UNIT[toMeasure]} · RIR 1 · rest 3:20`]);
    expect(screen.getByText(`Load Type changed from ${from} to ${to}: check this Set Prescription.`)).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Edit Sled" }));
    // Only the new measure's range fields, holding the targets shown above.
    expectFields(/^M(in|ax) /, [`Min ${toMeasure}`, `Max ${toMeasure}`], range.split("–"));
    // Only the new Load Type's load field, if it has one, and empty: the old load meant something else.
    const loadField = LOAD_FIELD[to];
    expectFields(/^(?!Decrease |Increase ).*\(kg\)$/, loadField ? [`${loadField} (kg)`] : [], loadField ? [""] : []);
    await fireEvent.press(screen.getByRole("button", { name: "Save Set Prescription" }));
    expect(screen.queryByText(/Load Type changed/)).toBeNull();
    expect(api.listExerciseSlots(template.id)[0]).toMatchObject({ prescribedFor: to, loadKg: null });
  });
});

describe("Supersets in the Workout Template editor", () => {
  /** A template with Bench, Fly, Plank and Dip, in that order. */
  const setupFour = () => {
    const ctx = setup();
    for (const id of ["Dumbbell_Bench_Press", "Dumbbell_Fly", "Plank", "Weighted_Dip"]) ctx.api.addExerciseSlot(ctx.template.id, id);
    return ctx;
  };
  const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
  const select = (name: string) => fireEvent.press(screen.getByRole("checkbox", { name: `Select ${name}` }));
  /** Checks the Superset blocks on screen, top to bottom, by their accessible names. */
  const expectSupersets = (labels: string[]) => {
    const blocks = screen.queryAllByTestId("superset");
    expect(blocks).toHaveLength(labels.length);
    for (const [i, label] of labels.entries()) expect(blocks[i]).toHaveAccessibleName(label);
  };
  /** Checks the Exercises of the slots on screen, top to bottom. */
  const expectNames = (names: string[]) => expectTexts(screen.queryAllByTestId("exercise-slot-name"), names);

  it("groups two or more adjacent selected slots into a Superset block and ungroups it", async () => {
    const { api, template } = setupFour();
    await openAt(api, `/workout-templates/${template.id}`);
    expect(screen.queryByRole("button", { name: "Group into Superset" })).toBeNull();
    await select("Dumbbell Bench Press");
    expect(screen.getByRole("button", { name: "Group into Superset", disabled: true })).toBeTruthy();
    expect(screen.getByText("Select two or more Exercise Slots to group them into a Superset.")).toBeTruthy();
    await select("Plank");
    expect(screen.getByText("A Superset's Exercise Slots must be next to each other.")).toBeTruthy();
    await select("Plank");
    await select("Dumbbell Fly");
    await press("Group into Superset");
    expectSupersets(["Superset Dumbbell Bench Press + Dumbbell Fly"]);
    expect(screen.queryByRole("button", { name: "Group into Superset" })).toBeNull();
    expect(api.listExerciseSlots(template.id).map((s) => s.supersetId !== null)).toEqual([true, true, false, false]);

    await press("Ungroup Dumbbell Bench Press + Dumbbell Fly");
    expectSupersets([]);
    expect(api.listExerciseSlots(template.id).every((s) => s.supersetId === null)).toBe(true);
  });

  it("shows a rest duration only on the last slot of a Superset, in the summary and the form", async () => {
    const { api, template } = setupFour();
    const [bench, fly] = api.listExerciseSlots(template.id);
    api.groupSuperset(template.id, [bench.id, fly.id]);
    await openAt(api, `/workout-templates/${template.id}`);
    expectSlots([
      "Dumbbell Bench Press: 3 × 6–15 reps",
      "Dumbbell Fly: 3 × 6–15 reps · rest 2:30",
      "Plank: 3 × 30–60 s · rest 2:30",
      "Weighted Dip: 3 × 6–15 reps · rest 2:30",
    ]);
    await press("Edit Dumbbell Bench Press");
    expect(screen.queryByLabelText("Rest (seconds)")).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Sets"), "4");
    await press("Save Set Prescription");
    // The hidden rest keeps its value.
    expect(api.listExerciseSlots(template.id)[0]).toMatchObject({ sets: 4, restSeconds: 150 });
    await press("Edit Dumbbell Fly");
    expect(screen.getByLabelText("Rest (seconds)")).toHaveDisplayValue("150");
  });

  it("moves a Superset as a block, moves single slots past it, and reorders within it", async () => {
    const { api, template } = setupFour();
    const [, fly, plank] = api.listExerciseSlots(template.id);
    api.groupSuperset(template.id, [fly.id, plank.id]);
    await openAt(api, `/workout-templates/${template.id}`);
    expectNames(["Dumbbell Bench Press", "Dumbbell Fly", "Plank", "Weighted Dip"]);

    await press("Move Superset up Dumbbell Fly + Plank");
    expectNames(["Dumbbell Fly", "Plank", "Dumbbell Bench Press", "Weighted Dip"]);
    expect(screen.getByRole("button", { name: "Move Superset up Dumbbell Fly + Plank", disabled: true })).toBeTruthy();
    await press("Move up Weighted Dip");
    await press("Move up Weighted Dip");
    expectNames(["Weighted Dip", "Dumbbell Fly", "Plank", "Dumbbell Bench Press"]);
    await press("Move down Weighted Dip");
    expectNames(["Dumbbell Fly", "Plank", "Weighted Dip", "Dumbbell Bench Press"]);

    expect(screen.getByRole("button", { name: "Move up Dumbbell Fly", disabled: true })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Move down Plank", disabled: true })).toBeTruthy();
    await press("Move down Dumbbell Fly");
    expectNames(["Plank", "Dumbbell Fly", "Weighted Dip", "Dumbbell Bench Press"]);
    expectSupersets(["Superset Plank + Dumbbell Fly"]);
    expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual([
      "Plank",
      "Dumbbell Fly",
      "Weighted Dip",
      "Dumbbell Bench Press",
    ]);
  });

  describe("keeps an open Set Prescription draft through Superset changes", () => {
    const slotIds = (api: AppDataApi, templateId: string) =>
      Object.fromEntries(api.listExerciseSlots(templateId).map((s) => [s.exerciseId, s.id]));
    /**
     * Each case: the Exercises grouped beforehand (by id), the Exercise whose form is open, and what the
     * user does while it is open. The edited slot survives each, but its Superset (and so the rendered
     * block around it) changes or stays.
     */
    const cases: { name: string; groups: string[][]; edited: string; change: () => Promise<unknown> }[] = [
      {
        name: "grouping the edited standalone slot",
        groups: [],
        edited: "Dumbbell Bench Press",
        change: async () => {
          await select("Dumbbell Bench Press");
          await select("Dumbbell Fly");
          await press("Group into Superset");
        },
      },
      {
        name: "regrouping all members of its Superset",
        groups: [["Dumbbell_Bench_Press", "Dumbbell_Fly"]],
        edited: "Dumbbell Fly",
        change: async () => {
          await select("Dumbbell Bench Press");
          await select("Dumbbell Fly");
          await press("Group into Superset");
        },
      },
      {
        name: "regrouping it with a standalone neighbour",
        groups: [["Dumbbell_Bench_Press", "Dumbbell_Fly"]],
        edited: "Dumbbell Fly",
        change: async () => {
          await select("Dumbbell Fly");
          await select("Plank");
          await press("Group into Superset");
        },
      },
      {
        name: "ungrouping its Superset",
        groups: [["Dumbbell_Bench_Press", "Dumbbell_Fly"]],
        edited: "Dumbbell Fly",
        change: () => press("Ungroup Dumbbell Bench Press + Dumbbell Fly"),
      },
      {
        name: "deleting its partner from a two-slot Superset",
        groups: [["Dumbbell_Bench_Press", "Dumbbell_Fly"]],
        edited: "Dumbbell Fly",
        change: () => press("Delete Dumbbell Bench Press"),
      },
      {
        name: "deleting another member of a three-slot Superset",
        groups: [["Dumbbell_Bench_Press", "Dumbbell_Fly", "Plank"]],
        edited: "Dumbbell Fly",
        change: () => press("Delete Plank"),
      },
      {
        name: "regrouping its partner away, dissolving it as a singleton remainder",
        groups: [["Dumbbell_Bench_Press", "Dumbbell_Fly"]],
        edited: "Dumbbell Bench Press",
        change: async () => {
          await select("Dumbbell Fly");
          await select("Plank");
          await press("Group into Superset");
        },
      },
      {
        name: "splitting off the later remainder it is in, with a new id",
        groups: [["Dumbbell_Bench_Press", "Dumbbell_Fly", "Plank", "Weighted_Dip", "Rowing_Stationary", "Barbell_Bench_Press"]],
        edited: "Rowing Stationary",
        change: async () => {
          await select("Plank");
          await select("Weighted Dip");
          await press("Group into Superset");
        },
      },
      {
        name: "splitting off a later singleton remainder, which dissolves",
        groups: [["Dumbbell_Bench_Press", "Dumbbell_Fly", "Plank", "Weighted_Dip", "Rowing_Stationary"]],
        edited: "Rowing Stationary",
        change: async () => {
          await select("Plank");
          await select("Weighted Dip");
          await press("Group into Superset");
        },
      },
      {
        name: "splitting off the earlier remainder it is in, which keeps its id",
        groups: [["Dumbbell_Bench_Press", "Dumbbell_Fly", "Plank", "Weighted_Dip", "Rowing_Stationary", "Barbell_Bench_Press"]],
        edited: "Dumbbell Fly",
        change: async () => {
          await select("Plank");
          await select("Weighted Dip");
          await press("Group into Superset");
        },
      },
      {
        name: "moving its Superset as a block",
        groups: [["Dumbbell_Fly", "Plank"]],
        edited: "Plank",
        change: () => press("Move Superset up Dumbbell Fly + Plank"),
      },
      {
        name: "moving a standalone neighbour past its Superset",
        groups: [["Dumbbell_Fly", "Plank"]],
        edited: "Dumbbell Fly",
        change: () => press("Move up Weighted Dip"),
      },
    ];

    it.each(cases)("$name", async ({ groups, edited, change }) => {
      const ctx = setupFour();
      for (const id of ["Rowing_Stationary", "Barbell_Bench_Press"]) ctx.api.addExerciseSlot(ctx.template.id, id);
      const ids = slotIds(ctx.api, ctx.template.id);
      for (const group of groups)
        ctx.api.groupSuperset(
          ctx.template.id,
          group.map((id) => ids[id]),
        );
      await openAt(ctx.api, `/workout-templates/${ctx.template.id}`);
      await press(`Edit ${edited}`);
      await fireEvent.changeText(screen.getByLabelText("Sets"), "5");
      await change();
      expect(screen.getByLabelText("Sets")).toHaveDisplayValue("5");
      await press("Save Set Prescription");
      expect(ctx.api.listExerciseSlots(ctx.template.id).find((s) => s.exerciseName === edited)?.sets).toBe(5);
    });
  });

  describe("ignores a Rest draft once Rest no longer follows the open slot", () => {
    /**
     * Opens a form whose Rest shows, enters `rest`, then hides Rest: by moving Bench below Fly in their
     * Superset (move), grouping standalone Bench before Fly (group), or regrouping Fly, last in its
     * Superset with Bench, before Plank (regroup).
     */
    const hideRest = async (rest: string, hide: "move" | "group" | "regroup") => {
      const ctx = setupFour();
      const [bench, fly] = ctx.api.listExerciseSlots(ctx.template.id);
      if (hide !== "group") ctx.api.groupSuperset(ctx.template.id, [bench.id, fly.id]);
      await openAt(ctx.api, `/workout-templates/${ctx.template.id}`);
      const edited = hide === "group" ? "Dumbbell Bench Press" : "Dumbbell Fly";
      await press(`Edit ${edited}`);
      await fireEvent.changeText(screen.getByLabelText("Rest (seconds)"), rest);
      if (hide === "move") await press("Move down Dumbbell Bench Press");
      else {
        await select(edited);
        await select(hide === "group" ? "Dumbbell Fly" : "Plank");
        await press("Group into Superset");
      }
      expect(screen.queryByLabelText("Rest (seconds)")).toBeNull();
      await fireEvent.changeText(screen.getByLabelText("Sets"), "4");
      await press("Save Set Prescription");
      return ctx.api.listExerciseSlots(ctx.template.id).find((s) => s.exerciseName === edited)!;
    };

    it.each(["move", "group", "regroup"] as const)("keeps the saved rest for a valid changed draft (%s)", async (hide) => {
      expect(await hideRest("90", hide)).toMatchObject({ sets: 4, restSeconds: 150 });
    });

    it.each(["move", "group", "regroup"] as const)("does not block saving on an invalid hidden draft (%s)", async (hide) => {
      expect(await hideRest("", hide)).toMatchObject({ sets: 4, restSeconds: 150 });
    });

    it("shows and saves the Rest draft again once Rest follows the slot again", async () => {
      const { api, template } = setupFour();
      const [bench, fly] = api.listExerciseSlots(template.id);
      api.groupSuperset(template.id, [bench.id, fly.id]);
      await openAt(api, `/workout-templates/${template.id}`);
      await press("Edit Dumbbell Fly");
      await fireEvent.changeText(screen.getByLabelText("Rest (seconds)"), "90");
      await press("Move down Dumbbell Bench Press");
      expect(screen.queryByLabelText("Rest (seconds)")).toBeNull();
      await press("Move up Dumbbell Bench Press");
      expect(screen.getByLabelText("Rest (seconds)")).toHaveDisplayValue("90");
      await press("Save Set Prescription");
      expect(api.listExerciseSlots(template.id).find((s) => s.exerciseName === "Dumbbell Fly")?.restSeconds).toBe(90);
    });
  });

  it("dissolves a two-slot Superset when one of its slots is deleted", async () => {
    const { api, template } = setupFour();
    const [bench, fly] = api.listExerciseSlots(template.id);
    api.groupSuperset(template.id, [bench.id, fly.id]);
    await openAt(api, `/workout-templates/${template.id}`);
    expect(screen.getByTestId("superset")).toHaveAccessibleName("Superset Dumbbell Bench Press + Dumbbell Fly");
    await press("Delete Dumbbell Fly");
    expect(screen.queryByTestId("superset")).toBeNull();
    expectSlots([
      "Dumbbell Bench Press: 3 × 6–15 reps · rest 2:30",
      "Plank: 3 × 30–60 s · rest 2:30",
      "Weighted Dip: 3 × 6–15 reps · rest 2:30",
    ]);
  });
});
