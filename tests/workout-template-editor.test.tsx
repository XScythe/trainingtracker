import { Stack } from "expo-router";
import { measured } from "../src/domain/set-prescription";
import { act, fireEvent, renderRouter, screen, testRouter } from "expo-router/testing-library";
import { BackHandler, Dimensions } from "react-native";
import EditProgramRoute from "../app/(tabs)/(train)/programs/[id]";
import AddExerciseRoute from "../app/(tabs)/(train)/workout-templates/[id]/add-exercise";
import EditWorkoutTemplateRoute from "../app/(tabs)/(train)/workout-templates/[id]/index";
import { LOAD_TYPE_LABELS } from "../src/components/ExerciseEditor";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { UNDO_MS } from "../src/components/useUndoableDelete";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import { LOAD_TYPES, type LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings } from "../src/domain/gym-profile";
import type { GoalProfile } from "../src/domain/program";
import { displayToKg, kg } from "../src/domain/units";
import { placedText } from "./support/text-layout";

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
  await fireEvent.press(screen.getByRole("button", { name: templateName }));
};

const expectPicker = (names: string[]) => {
  const items = screen.queryAllByTestId("picker-exercise");
  expect(items).toHaveLength(names.length);
  for (const [i, name] of names.entries()) expect(items[i]).toHaveAccessibleName(name);
};
/** Checks the Exercise Slots on screen, top to bottom, by the Exercise and Set Prescription each row shows. */
const expectSlots = (rows: string[]) => {
  const slots = screen.queryAllByTestId("exercise-slot");
  expect(slots).toHaveLength(rows.length);
  for (const [i, row] of rows.entries()) {
    const [name, summary] = row.split(": ");
    expect(slots[i]).toHaveAccessibleName(name);
    // Before the name stands the Exercise's photo, or an icon, which reads as a glyph here.
    expect(slots[i]).toHaveTextContent(`${name}${summary}`, { exact: false });
  }
};
/** The Exercises of the slots on screen, top to bottom. */
const expectNames = (names: string[]) => {
  const slots = screen.queryAllByTestId("exercise-slot");
  expect(slots).toHaveLength(names.length);
  for (const [i, name] of names.entries()) expect(slots[i]).toHaveAccessibleName(name);
};
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
/** Opens the ⋮ menu of an item and presses one of its entries, as the user does. */
const choose = async (item: string, entry: string) => {
  await press(`More options ${item}`);
  await press(`${entry} ${item}`);
};
/** Opens an Exercise Slot's Set Prescription sheet by tapping its row. */
const edit = (name: string) => press(name);
const closeSheet = () => fireEvent(screen.getByTestId("bottom-sheet"), "requestClose");
/** Picks a rest in the open Set Prescription sheet: its Rest row opens a sheet of durations. */
const chooseRest = async (now: string, next: string) => {
  await press(`Rest: ${now}`);
  await fireEvent.press(screen.getByRole("radio", { name: next }));
};
/** Moves a row one place with a screen reader's increment or decrement of its handle. */
const nudge = (name: string, by: "increment" | "decrement") =>
  fireEvent(screen.getByRole("adjustable", { name: `Reorder ${name}` }), "accessibilityAction", { nativeEvent: { actionName: by } });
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
    // The common ones first, then the others by name.
    expectPicker(["Add Plank", "Add Dumbbell Bench Press", "Add Weighted Dip"]);
    await press("Filters");
    await fireEvent.press(screen.getByText(/^Show all, not just/));
    await press("Show 5 Exercises");
    expectPicker(["Add Plank", "Add Dumbbell Bench Press", "Add Rowing Stationary", "Add Barbell Bench Press", "Add Weighted Dip"]);
    await fireEvent.changeText(screen.getByLabelText("Search exercises"), "bench");
    expectPicker(["Add Dumbbell Bench Press", "Add Barbell Bench Press"]);
  });

  it("adds the picked Exercise as a slot with the Goal Profile's defaults", async () => {
    const { api, program, template } = setup("Strength");
    await openTemplate(api, program.id);
    expect(screen.getByText("No Exercises yet")).toBeTruthy();
    await addSlot("Dumbbell Bench Press");
    expect(screen).toHavePathname(`/workout-templates/${template.id}`);
    // Strength, intermediate: 3-8 reps; rest 3-5 min, midpoint 4 min.
    expectSlots(["Dumbbell Bench Press: 3 × 3–8 · 4m"]);
    expect(api.listExerciseSlots(template.id)).toHaveLength(1);
  });

  it("closes on the stack's Back, and the template's Back then leaves to the Program", async () => {
    const { api, program, template } = setup();
    await openTemplate(api, program.id);
    await fireEvent.press(screen.getByRole("button", { name: "Add Exercise" }));
    await testRouter.back(`/workout-templates/${template.id}`);
    expect(screen.queryByTestId("picker-exercise")).toBeNull();
    expect(screen.getByText("No Exercises yet")).toBeTruthy();
    await addSlot("Plank");
    expectSlots(["Plank: 3 × 30–60 s · 2m 30s"]);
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
  it("does not repeat the Template's name in the content: the header holds it", async () => {
    const { api, program } = setup();
    await openTemplate(api, program.id);
    expect(screen.queryByText("Upper A")).toBeNull();
  });

  it("lists Exercise Slots as rows with a one-line summary and no buttons under them", async () => {
    const { api, program } = setup();
    await openTemplate(api, program.id);
    await addSlot("Dumbbell Bench Press");
    await addSlot("Plank");
    expectSlots(["Dumbbell Bench Press: 3 × 6–15 · 2m 30s", "Plank: 3 × 30–60 s · 2m 30s"]);
    for (const gone of ["Edit", "Move up", "Move down", "Duplicate", "Delete", "Select"]) {
      expect(screen.queryByRole("button", { name: new RegExp(`^${gone}`) })).toBeNull();
    }
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    // The expected length, the row, its ⋮ and the Add Exercise footer are the only buttons.
    expect(screen.getAllByRole("button")).toHaveLength(1 + 2 * 2 + 1);
  });

  it("says about how long the sets take, until a length is chosen, which each Session starts with", async () => {
    const { api, template } = setup();
    api.addExerciseSlot(template.id, "Dumbbell_Bench_Press");
    await openAt(api, `/workout-templates/${template.id}`);
    // Three sets of 42 s, two rests of 2m 30s and a minute to set up.
    await fireEvent.press(screen.getByRole("button", { name: "Expected length: About 10m" }));
    await fireEvent.press(screen.getByRole("radio", { name: "45m" }));
    expect(screen.getByRole("button", { name: "Expected length: 45m" })).toBeTruthy();
    expect(api.startSession({ workoutTemplateId: template.id }).expectedMinutes).toBe(45);
    await fireEvent.press(screen.getByRole("button", { name: "Expected length: 45m" }));
    await fireEvent.press(screen.getByRole("radio", { name: "By its sets" }));
    expect(api.getWorkoutTemplate(template.id)!.expectedMinutes).toBeNull();
  });

  it("reorders Exercise Slots with the handle, and the order persists", async () => {
    const { api, program, template } = setup();
    await openTemplate(api, program.id);
    await addSlot("Dumbbell Bench Press");
    await addSlot("Plank");
    await addSlot("Weighted Dip");
    for (const row of screen.getAllByTestId("reorder-row")) {
      await fireEvent(row, "layout", { nativeEvent: { layout: { height: 56, x: 0, y: 0, width: 300 } } });
    }
    const handle = screen.getByRole("adjustable", { name: "Reorder Weighted Dip" });
    await fireEvent(handle, "responderGrant", { nativeEvent: { pageY: 300 } });
    await fireEvent(handle, "responderMove", { nativeEvent: { pageY: 260 } });
    await fireEvent(handle, "responderMove", { nativeEvent: { pageY: 180 } });
    await fireEvent(handle, "responderRelease", { nativeEvent: { pageY: 180 } });
    expectNames(["Weighted Dip", "Dumbbell Bench Press", "Plank"]);
    expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual(["Weighted Dip", "Dumbbell Bench Press", "Plank"]);
    // Coming back to the screen shows the same order.
    await testRouter.back(`/programs/${program.id}`);
    await fireEvent.press(screen.getByRole("button", { name: "Upper A" }));
    expectNames(["Weighted Dip", "Dumbbell Bench Press", "Plank"]);
  });

  it("moves a row one place with a screen reader, and no further than the ends", async () => {
    const { api, template } = setup();
    for (const id of ["Dumbbell_Bench_Press", "Plank"]) api.addExerciseSlot(template.id, id);
    await openAt(api, `/workout-templates/${template.id}`);
    await nudge("Dumbbell Bench Press", "increment");
    expectNames(["Plank", "Dumbbell Bench Press"]);
    await nudge("Dumbbell Bench Press", "increment");
    await nudge("Plank", "decrement");
    expectNames(["Plank", "Dumbbell Bench Press"]);
    expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual(["Plank", "Dumbbell Bench Press"]);
  });

  it("keeps the order when a drag is dropped in place or taken over", async () => {
    const { api, template } = setup();
    for (const id of ["Dumbbell_Bench_Press", "Plank"]) api.addExerciseSlot(template.id, id);
    await openAt(api, `/workout-templates/${template.id}`);
    const handle = screen.getByRole("adjustable", { name: "Reorder Dumbbell Bench Press" });
    await fireEvent(handle, "responderGrant", { nativeEvent: { pageY: 100 } });
    await fireEvent(handle, "responderRelease", { nativeEvent: { pageY: 100 } });
    await fireEvent(handle, "responderGrant", { nativeEvent: { pageY: 100 } });
    await fireEvent(handle, "responderMove", { nativeEvent: { pageY: 400 } });
    await fireEvent(handle, "responderTerminate", { nativeEvent: { pageY: 400 } });
    expectNames(["Dumbbell Bench Press", "Plank"]);
    expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual(["Dumbbell Bench Press", "Plank"]);
  });

  it("duplicates an Exercise Slot from its menu", async () => {
    const { api, program, template } = setup();
    await openTemplate(api, program.id);
    await addSlot("Plank");
    await choose("Plank", "Duplicate");
    expectNames(["Plank", "Plank"]);
    expect(api.listExerciseSlots(template.id)).toHaveLength(2);
  });

  describe("deleting an Exercise Slot", () => {
    const withTwo = async () => {
      const ctx = setup();
      for (const id of ["Dumbbell_Bench_Press", "Plank"]) ctx.api.addExerciseSlot(ctx.template.id, id);
      await openAt(ctx.api, `/workout-templates/${ctx.template.id}`);
      return ctx;
    };

    it("puts Delete last in the menu", async () => {
      await withTwo();
      await press("More options Plank");
      const entries = screen.getAllByRole("button").filter((b) => String(b.props.accessibilityLabel).endsWith("Plank"));
      expect(entries.at(-1)).toHaveAccessibleName("Delete Plank");
    });

    it("hides the row at once with an undo snackbar, and undo restores it where it was", async () => {
      const { api, template } = await withTwo();
      await choose("Dumbbell Bench Press", "Delete");
      expectNames(["Plank"]);
      expect(screen.getByText("Deleted Dumbbell Bench Press")).toBeTruthy();
      await press("Undo");
      expectNames(["Dumbbell Bench Press", "Plank"]);
      expect(screen.queryByText("Deleted Dumbbell Bench Press")).toBeNull();
      expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual(["Dumbbell Bench Press", "Plank"]);
    });

    it("deletes the slot for good when the undo time is up", async () => {
      jest.useFakeTimers();
      try {
        const { api, template } = await withTwo();
        await choose("Plank", "Delete");
        expect(api.listExerciseSlots(template.id)).toHaveLength(2);
        await act(async () => jest.advanceTimersByTime(UNDO_MS));
        expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual(["Dumbbell Bench Press"]);
        expect(screen.queryByText("Deleted Plank")).toBeNull();
        expectNames(["Dumbbell Bench Press"]);
      } finally {
        jest.useRealTimers();
      }
    });

    it("deletes the slot for good when Back leaves the screen", async () => {
      const { api, program, template } = setup();
      for (const id of ["Dumbbell_Bench_Press", "Plank"]) api.addExerciseSlot(template.id, id);
      await openTemplate(api, program.id);
      await choose("Plank", "Delete");
      await testRouter.back(`/programs/${program.id}`);
      expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual(["Dumbbell Bench Press"]);
    });

    it("deletes the slot for good when the Exercise picker opens over the screen", async () => {
      const { api, template } = await withTwo();
      await choose("Plank", "Delete");
      await press("Add Exercise");
      expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual(["Dumbbell Bench Press"]);
    });

    it("shows the empty list, and undo brings the row back, when the only slot is deleted", async () => {
      const { api, template } = setup();
      api.addExerciseSlot(template.id, "Plank");
      await openAt(api, `/workout-templates/${template.id}`);
      await choose("Plank", "Delete");
      expect(screen.getByText("No Exercises yet")).toBeTruthy();
      await press("Undo");
      expectNames(["Plank"]);
      expect(screen.queryByText("No Exercises yet")).toBeNull();
    });
  });

  it("edits sets, rep range, target RIR, rest and load in a sheet, in the user's unit and stored in kg", async () => {
    const { api, template } = setup();
    api.setWeightUnit("lb");
    api.addExerciseSlot(template.id, "Dumbbell_Bench_Press");
    await openAt(api, `/workout-templates/${template.id}`);
    await edit("Dumbbell Bench Press");
    expect(screen.getByTestId("bottom-sheet")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Sets"), "4");
    await fireEvent.changeText(screen.getByLabelText("Min reps"), "8");
    await fireEvent.changeText(screen.getByLabelText("Max reps"), "12");
    await fireEvent.changeText(screen.getByLabelText("Reps to leave (RIR)"), "2");
    await chooseRest("2m 30s", "1m 30s");
    await fireEvent.changeText(screen.getByLabelText("Target load (lb)"), "135");
    await press("Save Set Prescription");
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
    expectSlots(["Dumbbell Bench Press: 4 × 8–12 · leave 2 · 1m 30s · 135 lb"]);
    const [slot] = api.listExerciseSlots(template.id);
    expect(slot).toMatchObject({ sets: 4, min: 8, max: 12, rir: 2, restSeconds: 90 });
    // 135 lb = 61.235 kg.
    expect(slot.loadKg).toBeCloseTo(61.235, 3);

    api.setWeightUnit("kg");
    await edit("Dumbbell Bench Press");
    expect(screen.getByLabelText("Target load (kg)")).toHaveDisplayValue("61.2");
  });

  it("blocks saving a minimum above the maximum and clears optional fields", async () => {
    const { api, template } = setup();
    const slot = api.addExerciseSlot(template.id, "Dumbbell_Bench_Press");
    api.updateSetPrescription(slot.id, { ...slot, rir: 1, loadKg: kg(20) });
    await openAt(api, `/workout-templates/${template.id}`);
    await edit("Dumbbell Bench Press");
    await fireEvent.changeText(screen.getByLabelText("Min reps"), "16");
    expect(screen.getByText("Min reps must not exceed max reps")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save Set Prescription", disabled: true })).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Min reps"), "10");
    await fireEvent.changeText(screen.getByLabelText("Reps to leave (RIR)"), "");
    await fireEvent.changeText(screen.getByLabelText("Target load (kg)"), "");
    await press("Save Set Prescription");
    expect(api.listExerciseSlots(template.id)[0]).toMatchObject({ min: 10, max: 15, rir: null, loadKg: null });
  });

  it("closes the sheet without saving, a typed draft only once it is discarded", async () => {
    const { api, template } = setup();
    api.addExerciseSlot(template.id, "Dumbbell_Bench_Press");
    await openAt(api, `/workout-templates/${template.id}`);
    await edit("Dumbbell Bench Press");
    await fireEvent.changeText(screen.getByLabelText("Sets"), "");
    expect(screen.getByRole("button", { name: "Save Set Prescription", disabled: true })).toBeTruthy();
    await closeSheet();
    await press("Discard changes");
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
    expect(api.listExerciseSlots(template.id)[0].sets).toBe(3);
    expectSlots(["Dumbbell Bench Press: 3 × 6–15 · 2m 30s"]);
    // Reopened, the draft is gone: the saved values show.
    await edit("Dumbbell Bench Press");
    expect(screen.getByLabelText("Sets")).toHaveDisplayValue("3");
    await press("Close");
    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
  });

  it("gives time-held Exercises seconds fields and distance Exercises km fields, without load", async () => {
    const { api, template } = setup();
    api.addExerciseSlot(template.id, "Plank");
    api.addExerciseSlot(template.id, "Rowing_Stationary");
    await openAt(api, `/workout-templates/${template.id}`);
    await edit("Plank");
    expect(screen.getByLabelText("Min seconds")).toBeTruthy();
    expect(screen.queryByLabelText("Min reps")).toBeNull();
    expect(screen.queryByLabelText(/load|Assistance/)).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Max seconds"), "45");
    await press("Save Set Prescription");

    await edit("Rowing Stationary");
    await fireEvent.changeText(screen.getByLabelText("Min km"), "0.5");
    await fireEvent.changeText(screen.getByLabelText("Max km"), "1.5");
    await press("Save Set Prescription");
    expectSlots(["Plank: 3 × 30–45 s · 2m 30s", "Rowing Stationary: 3 × 0.5–1.5 km · 2m 30s"]);
  });

  it("labels a bodyweight Exercise's load as added load", async () => {
    const { api, template } = setup();
    api.addExerciseSlot(template.id, "Weighted_Dip");
    await openAt(api, `/workout-templates/${template.id}`);
    await edit("Weighted Dip");
    await fireEvent.changeText(screen.getByLabelText("Added load (kg)"), "10");
    await press("Save Set Prescription");
    expectSlots(["Weighted Dip: 3 × 6–15 · 2m 30s · +10 kg"]);
    expect(api.listExerciseSlots(template.id)[0].loadKg).toBe(10);
  });

  it("keeps showing and editing a slot's saved load when its Exercise is gone from the library", async () => {
    const db = openTestDatabase();
    const before = createAppDataApi(db, [exercise("Weighted Dip", "body only", "bodyweight")]);
    const template = before.addWorkoutTemplate(before.createProgram({ name: "P", goalProfile: "Hypertrophy" }).id, "Upper A");
    const slot = before.addExerciseSlot(template.id, "Weighted_Dip");
    before.updateSetPrescription(slot.id, { ...slot, loadKg: kg(12.5) });
    await openAt(createAppDataApi(db, []), `/workout-templates/${template.id}`);
    expectSlots(["Weighted_Dip: 3 × 6–15 · 2m 30s · +12.5 kg"]);
    expect(screen.queryByText(/Load Type changed/)).toBeNull();
    await edit("Weighted_Dip");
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
    expect(screen.getByText("No Exercises yet")).toBeTruthy();
  });

  it("leaves the Program editor showing the new Exercise count after Exercises are added", async () => {
    const { api, program } = setup();
    await openTemplate(api, program.id);
    await addSlot("Plank");
    await testRouter.back(`/programs/${program.id}`);
    expect(screen.getByRole("button", { name: "Upper A" })).toHaveTextContent(/1 Exercise · \d+ sets$/);
  });
});

const MEASURE_UNIT = { reps: "", seconds: " s", km: " km" } as const;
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
    expectSlots([`Sled: 5 × ${range}${MEASURE_UNIT[toMeasure]} · ${toMeasure === "reps" ? "leave" : "RIR"} 1 · 3m 20s`]);
    expect(
      screen.getByText(`Load Type changed from ${LOAD_TYPE_LABELS[from]} to ${LOAD_TYPE_LABELS[to]}: check this Set Prescription.`),
    ).toBeTruthy();

    await edit("Sled");
    // Only the new measure's range fields, holding the targets shown above.
    expectFields(/^M(in|ax) /, [`Min ${toMeasure}`, `Max ${toMeasure}`], range.split("–"));
    // Only the new Load Type's load field, if it has one, and empty: the old load meant something else.
    const loadField = LOAD_FIELD[to];
    expectFields(/^(?!Decrease |Increase ).*\(kg\)$/, loadField ? [`${loadField} (kg)`] : [], loadField ? [""] : []);
    await press("Save Set Prescription");
    expect(screen.queryByText(/Load Type changed/)).toBeNull();
    expect(api.listExerciseSlots(template.id)[0]).toMatchObject({ prescribedFor: to, loadKg: null });
  });
});

describe.each([320, 360])("an Exercise Slot's summary, at most two lines beside its photo on a %i dp phone", (phone) => {
  const { window, screen: device } = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
  beforeEach(() => Dimensions.set({ window: { ...window, width: phone }, screen: { ...device, width: phone } }));
  afterEach(() => Dimensions.set({ window, screen: device }));

  const SLOTS = {
    reps: ["Dumbbell_Bench_Press", "3 × 8–12", { min: 8, max: 12 }],
    seconds: ["Plank", "3 × 30–60 s", { min: 30, max: 60 }],
    km: ["Rowing_Stationary", "3 × 1–2 km", { min: 1, max: 2 }],
  } as const;
  const OPTIONAL = [
    ["neither", null, null],
    ["RIR", 2, null],
    ["a load", null, 60],
    ["RIR and a load", 2, 60],
  ] as const;
  const POSITIONS = ["a single slot", "an earlier Superset member", "the last Superset member"] as const;
  const CASES = (["reps", "seconds", "km"] as const).flatMap((measure) =>
    POSITIONS.flatMap((position) => OPTIONAL.map(([named, rir, load]) => [measure, position, named, rir, load] as const)),
  );
  /** What a line can lose where it breaks, in dp: the widest word of a summary. */
  const WIDEST_WORD = 50;
  /** The summaries on screen that two lines beside their photo on the phone may not hold, by the shipped font's widths. */
  const tooWide = () => {
    const summaries = placedText(phone).filter((t) => t.testID === "exercise-slot" && /^\d+ × /.test(t.shown));
    expect(summaries).toHaveLength(screen.getAllByTestId("exercise-slot").length);
    return summaries
      .filter((t) => t.line > 2 * t.width - WIDEST_WORD)
      .map((t) => `"${t.shown}" needs ${t.line} of two lines of ${t.width} dp`);
  };

  it.each(CASES)("%s, %s with %s", async (measure, position, _, rir, load) => {
    const [id, range, ends] = SLOTS[measure];
    const { api, template } = setup();
    const ids = [id, ...(position === "a single slot" ? [] : [id])].map((each) => api.addExerciseSlot(template.id, each).id);
    if (ids.length > 1) api.groupSuperset(template.id, ids);
    const at = position === "the last Superset member" ? 1 : 0;
    api.updateSetPrescription(ids[at], {
      sets: 3,
      ...measured(measure, ends),
      rir,
      restSeconds: 150,
      loadKg: load === null ? null : kg(load),
    });
    await openAt(api, `/workout-templates/${template.id}`);
    const rest = position === "an earlier Superset member" ? [] : ["2m 30s"];
    const summary = [
      range,
      ...(rir === null ? [] : [measure === "reps" ? `leave ${rir}` : `RIR ${rir}`]),
      ...rest,
      ...(load === null ? [] : [`${load} kg`]),
    ].join(" · ");
    const row = screen.getAllByTestId("exercise-slot")[at];
    expect(row).toHaveTextContent(new RegExp(`${summary.replaceAll(" ", "\\s")}$`));
    expect(tooWide()).toEqual([]);
    // Read in full where it is edited.
    await fireEvent.press(row);
    expect(screen.getByLabelText("Sets")).toHaveDisplayValue("3");
    expect(screen.getByLabelText(`Min ${measure}`)).toHaveDisplayValue(String(ends.min));
    expect(screen.getByLabelText(`Max ${measure}`)).toHaveDisplayValue(String(ends.max));
    expect(screen.getByLabelText(/^(Reps to leave \(RIR\)|RIR)$/)).toHaveDisplayValue(rir === null ? "" : String(rir));
    expect(screen.queryAllByRole("button", { name: "Rest: 2m 30s" })).toHaveLength(rest.length);
    // Only a count of reps has a load field.
    const loadFields = screen.queryAllByLabelText("Target load (kg)").map((field) => field.props.value as string);
    expect(loadFields).toEqual(measure === "reps" ? [load === null ? "" : String(load)] : []);
  });

  // Long summaries of each kind, each on the narrowest row: the last member of a Superset.
  it.each([
    ["a heavy load in lb", "Dumbbell_Bench_Press", "lb", 5, { min: 10, max: 15 }, 225.5, "5 × 10–15 · leave 2 · 10m · 225.5 lb"],
    ["a bodyweight load in lb", "Weighted_Dip", "lb", 5, { min: 10, max: 15 }, 45.5, "5 × 10–15 · leave 2 · 10m · +45.5 lb"],
    ["a long hold", "Plank", "kg", 10, { min: 90, max: 120 }, null, "10 × 90–120 s · RIR 2 · 10m"],
    ["a fractional distance", "Rowing_Stationary", "kg", 10, { min: 1.25, max: 2.75 }, null, "10 × 1.25–2.75 km · RIR 2 · 10m"],
  ] as const)("has room for %s", async (_, id, unit, sets, ends, load, summary) => {
    const { api, template } = setup();
    api.setWeightUnit(unit);
    const ids = [id, id].map((each) => api.addExerciseSlot(template.id, each).id);
    api.groupSuperset(template.id, ids);
    api.updateSetPrescription(ids[1], {
      sets,
      ...measured(measureOf(api.getExercise(id)!.loadType), ends),
      rir: 2,
      restSeconds: 600,
      loadKg: load === null ? null : displayToKg(load, unit),
    });
    await openAt(api, `/workout-templates/${template.id}`);
    expect(screen.getAllByTestId("exercise-slot")[1]).toHaveTextContent(summary, { exact: false });
    expect(tooWide()).toEqual([]);
  });

  // Without this the checks above could pass by measuring nothing.
  it("counts a summary longer than its row as too wide", async () => {
    const { api, template } = setup();
    const slot = api.addExerciseSlot(template.id, "Dumbbell_Bench_Press");
    api.updateSetPrescription(slot.id, { ...slot, rir: 2, restSeconds: 150, loadKg: kg(1e20) });
    await openAt(api, `/workout-templates/${template.id}`);
    expect(tooWide()).toEqual([expect.stringContaining("100000000000000000000 kg")]);
  });
});

describe("rest in the Set Prescription sheet", () => {
  const MEASURED = [
    ["reps", "Dumbbell_Bench_Press", "Dumbbell Bench Press"],
    ["time", "Plank", "Plank"],
    ["distance", "Rowing_Stationary", "Rowing Stationary"],
  ] as const;
  /** The durations the open rest sheet offers, top to bottom. */
  const offered = () => screen.getAllByRole("radio").map((radio) => String(radio.props.accessibilityLabel));
  const openSlot = async (rest: number, id = "Dumbbell_Bench_Press", name = "Dumbbell Bench Press") => {
    const { api, template } = setup();
    const slot = api.addExerciseSlot(template.id, id);
    api.updateSetPrescription(slot.id, { ...slot, restSeconds: rest });
    await openAt(api, `/workout-templates/${template.id}`);
    await edit(name);
    return { saved: () => api.listExerciseSlots(template.id)[0].restSeconds };
  };

  it.each(MEASURED)("is a value that opens a sheet of choices, not a field, for %s", async (_, id, name) => {
    const { saved } = await openSlot(150, id, name);
    expect(screen.queryByLabelText(/Rest \(|Decrease Rest|Increase Rest/)).toBeNull();
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    await press("Rest: 2m 30s");
    expect(offered().length).toBeGreaterThan(3);
    expect(screen.getByRole("radio", { name: "2m 30s" })).toBeChecked();
    await fireEvent.press(screen.getByRole("radio", { name: "1m" }));
    // The choice closes its sheet and waits in the draft for Save.
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Rest: 1m" })).toBeTruthy();
    expect(saved()).toBe(150);
    await press("Save Set Prescription");
    expect(saved()).toBe(60);
  });

  it.each(
    MEASURED.flatMap(([measure, id, name]) =>
      [0, 1].map((member) => [measure, member === 0 ? "an earlier" : "the last", member, id, name] as const),
    ),
  )("in a Superset of %s slots, %s member", async (_, __, member, id) => {
    const { api, template } = setup();
    const ids = [id, id].map((each) => api.addExerciseSlot(template.id, each).id);
    api.groupSuperset(template.id, ids);
    await openAt(api, `/workout-templates/${template.id}`);
    await fireEvent.press(screen.getAllByTestId("exercise-slot")[member]);
    expect(screen.queryAllByRole("button", { name: /^Rest/ })).toHaveLength(member);
  });

  it("offers every duration in order, none to ten minutes, and each one saves", async () => {
    const { saved } = await openSlot(150);
    await press("Rest: 2m 30s");
    const choices = offered();
    const seconds = choices.map((text) => Number(/(\d+)m/.exec(text)?.[1] ?? 0) * 60 + Number(/(\d+)s/.exec(text)?.[1] ?? 0));
    expect(seconds).toEqual([...seconds].sort((a, b) => a - b));
    expect([seconds[0], seconds.at(-1)]).toEqual([0, 600]);
    await fireEvent(screen.getAllByTestId("bottom-sheet").at(-1)!, "requestClose");
    let now = "2m 30s";
    for (const [i, choice] of choices.entries()) {
      await chooseRest(now, choice);
      await press("Save Set Prescription");
      expect(saved()).toBe(seconds[i]);
      await edit("Dumbbell Bench Press");
      now = choice;
    }
  });

  it.each([
    [200, "3m 20s"],
    [1, "1s"],
    [5400, "1h 30m"],
  ])("keeps a custom duration of %i s: shown, offered beside the others and saved untouched", async (rest, shown) => {
    const { saved } = await openSlot(rest);
    expect(screen.getByRole("button", { name: `Rest: ${shown}` })).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Sets"), "4");
    await press("Save Set Prescription");
    expect(saved()).toBe(rest);

    await edit("Dumbbell Bench Press");
    await chooseRest(shown, "1m");
    // Still offered after another is picked, so it can be had back.
    await chooseRest("1m", shown);
    await press("Save Set Prescription");
    expect(saved()).toBe(rest);
  });

  it("changes nothing when its sheet is closed, and counts a new choice as a draft", async () => {
    await openSlot(150);
    await press("Rest: 2m 30s");
    await fireEvent(screen.getAllByTestId("bottom-sheet").at(-1)!, "requestClose");
    expect(screen.getAllByTestId("bottom-sheet")).toHaveLength(1);
    await chooseRest("2m 30s", "4m");
    await closeSheet();
    expect(screen.getByText("Unsaved changes.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rest: 4m" })).toBeTruthy();
  });
});

describe("Supersets in the Workout Template editor", () => {
  /** A template with Bench, Fly, Plank and Dip, in that order. */
  const setupFour = () => {
    const ctx = setup();
    for (const id of ["Dumbbell_Bench_Press", "Dumbbell_Fly", "Plank", "Weighted_Dip"]) ctx.api.addExerciseSlot(ctx.template.id, id);
    return ctx;
  };
  /** Checks the Superset blocks on screen, top to bottom, by their accessible names. */
  const expectSupersets = (labels: string[]) => {
    const blocks = screen.queryAllByTestId("superset");
    expect(blocks).toHaveLength(labels.length);
    for (const [i, label] of labels.entries()) expect(blocks[i]).toHaveAccessibleName(label);
  };

  it("groups a slot with the next one from its menu, and ungroups the Superset from its own menu", async () => {
    const { api, template } = setupFour();
    await openAt(api, `/workout-templates/${template.id}`);
    expect(screen.queryByRole("checkbox")).toBeNull();
    await choose("Dumbbell Bench Press", "Superset with next");
    expectSupersets(["Superset Dumbbell Bench Press + Dumbbell Fly"]);
    expect(api.listExerciseSlots(template.id).map((s) => s.supersetId !== null)).toEqual([true, true, false, false]);
    expectNames(["Dumbbell Bench Press", "Dumbbell Fly", "Plank", "Weighted Dip"]);

    await choose("Dumbbell Bench Press + Dumbbell Fly", "Ungroup");
    expectSupersets([]);
    expect(api.listExerciseSlots(template.id).every((s) => s.supersetId === null)).toBe(true);
  });

  it("offers no grouping with a next slot for the last one", async () => {
    const { api, template } = setupFour();
    await openAt(api, `/workout-templates/${template.id}`);
    await press("More options Weighted Dip");
    expect(screen.queryByRole("button", { name: "Superset with next Weighted Dip" })).toBeNull();
    expect(screen.getByRole("button", { name: "Duplicate Weighted Dip" })).toBeTruthy();
  });

  it("extends a Superset with the next slot from the Superset's menu, and a single slot joins the Superset after it", async () => {
    const { api, template } = setupFour();
    const [bench, fly] = api.listExerciseSlots(template.id);
    api.groupSuperset(template.id, [bench.id, fly.id]);
    await openAt(api, `/workout-templates/${template.id}`);
    await choose("Dumbbell Bench Press + Dumbbell Fly", "Superset with next");
    expectSupersets(["Superset Dumbbell Bench Press + Dumbbell Fly + Plank"]);

    await choose("Weighted Dip", "Duplicate");
    expectNames(["Dumbbell Bench Press", "Dumbbell Fly", "Plank", "Weighted Dip", "Weighted Dip"]);
    await choose("Dumbbell Bench Press + Dumbbell Fly + Plank", "Ungroup");
    await choose("Plank", "Superset with next");
    expectSupersets(["Superset Plank + Weighted Dip"]);
    expect(api.listExerciseSlots(template.id).map((s) => s.supersetId !== null)).toEqual([false, false, true, true, false]);
  });

  it("shows a rest duration only on the last slot of a Superset, in the summary and the form", async () => {
    const { api, template } = setupFour();
    const [bench, fly] = api.listExerciseSlots(template.id);
    api.groupSuperset(template.id, [bench.id, fly.id]);
    await openAt(api, `/workout-templates/${template.id}`);
    expectSlots([
      "Dumbbell Bench Press: 3 × 6–15",
      "Dumbbell Fly: 3 × 6–15 · 2m 30s",
      "Plank: 3 × 30–60 s · 2m 30s",
      "Weighted Dip: 3 × 6–15 · 2m 30s",
    ]);
    await edit("Dumbbell Bench Press");
    expect(screen.queryByRole("button", { name: /^Rest/ })).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Sets"), "4");
    await press("Save Set Prescription");
    // The hidden rest keeps its value.
    expect(api.listExerciseSlots(template.id)[0]).toMatchObject({ sets: 4, restSeconds: 150 });
    await edit("Dumbbell Fly");
    expect(screen.getByRole("button", { name: "Rest: 2m 30s" })).toBeTruthy();
  });

  it("moves a Superset as a block, a single slot past it, and a slot within it", async () => {
    const { api, template } = setupFour();
    const [, fly, plank] = api.listExerciseSlots(template.id);
    api.groupSuperset(template.id, [fly.id, plank.id]);
    await openAt(api, `/workout-templates/${template.id}`);
    expectNames(["Dumbbell Bench Press", "Dumbbell Fly", "Plank", "Weighted Dip"]);

    await nudge("Superset Dumbbell Fly + Plank", "decrement");
    expectNames(["Dumbbell Fly", "Plank", "Dumbbell Bench Press", "Weighted Dip"]);
    await nudge("Weighted Dip", "decrement");
    await nudge("Weighted Dip", "decrement");
    expectNames(["Weighted Dip", "Dumbbell Fly", "Plank", "Dumbbell Bench Press"]);
    await nudge("Weighted Dip", "increment");
    expectNames(["Dumbbell Fly", "Plank", "Weighted Dip", "Dumbbell Bench Press"]);

    await nudge("Dumbbell Fly", "increment");
    expectNames(["Plank", "Dumbbell Fly", "Weighted Dip", "Dumbbell Bench Press"]);
    expectSupersets(["Superset Plank + Dumbbell Fly"]);
    expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual([
      "Plank",
      "Dumbbell Fly",
      "Weighted Dip",
      "Dumbbell Bench Press",
    ]);
    // A slot never leaves its Superset by being moved: the first moves no further up inside it.
    await nudge("Plank", "decrement");
    expectNames(["Plank", "Dumbbell Fly", "Weighted Dip", "Dumbbell Bench Press"]);
  });

  it("drags a Superset's slot within it", async () => {
    const { api, template } = setupFour();
    const [, fly, plank] = api.listExerciseSlots(template.id);
    api.groupSuperset(template.id, [fly.id, plank.id]);
    await openAt(api, `/workout-templates/${template.id}`);
    for (const row of screen.getAllByTestId("reorder-row")) {
      await fireEvent(row, "layout", { nativeEvent: { layout: { height: 56, x: 0, y: 0, width: 300 } } });
    }
    const handle = screen.getByRole("adjustable", { name: "Reorder Dumbbell Fly" });
    await fireEvent(handle, "responderGrant", { nativeEvent: { pageY: 100 } });
    await fireEvent(handle, "responderMove", { nativeEvent: { pageY: 160 } });
    await fireEvent(handle, "responderRelease", { nativeEvent: { pageY: 160 } });
    expectNames(["Dumbbell Bench Press", "Plank", "Dumbbell Fly", "Weighted Dip"]);
    expectSupersets(["Superset Plank + Dumbbell Fly"]);
    expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual([
      "Dumbbell Bench Press",
      "Plank",
      "Dumbbell Fly",
      "Weighted Dip",
    ]);
  });

  it("dissolves a two-slot Superset when one of its slots is deleted, once the delete is final", async () => {
    const { api, template } = setupFour();
    const [bench, fly] = api.listExerciseSlots(template.id);
    api.groupSuperset(template.id, [bench.id, fly.id]);
    await openAt(api, `/workout-templates/${template.id}`);
    expect(screen.getByTestId("superset")).toHaveAccessibleName("Superset Dumbbell Bench Press + Dumbbell Fly");
    await choose("Dumbbell Fly", "Delete");
    expect(screen.queryByTestId("superset")).toBeNull();
    expectSlots(["Dumbbell Bench Press: 3 × 6–15 · 2m 30s", "Plank: 3 × 30–60 s · 2m 30s", "Weighted Dip: 3 × 6–15 · 2m 30s"]);
    // Undo puts the Superset back as it was.
    await press("Undo");
    expectSupersets(["Superset Dumbbell Bench Press + Dumbbell Fly"]);
    expect(api.listExerciseSlots(template.id).filter((s) => s.supersetId !== null)).toHaveLength(2);
  });

  describe("another row is edited while a delete waits", () => {
    /** A drag of a row's handle by `dy`, every row 56 dp tall. */
    const drag = async (label: string, dy: number) => {
      for (const row of screen.getAllByTestId("reorder-row")) {
        await fireEvent(row, "layout", { nativeEvent: { layout: { height: 56, x: 0, y: 0, width: 300 } } });
      }
      const handle = screen.getByRole("adjustable", { name: `Reorder ${label}` });
      await fireEvent(handle, "responderGrant", { nativeEvent: { pageY: 200 } });
      await fireEvent(handle, "responderMove", { nativeEvent: { pageY: 200 + dy } });
      await fireEvent(handle, "responderRelease", { nativeEvent: { pageY: 200 + dy } });
    };
    const [bench, fly, plank, dip] = ["Dumbbell Bench Press", "Dumbbell Fly", "Plank", "Weighted Dip"];
    type Edit = [
      edit: string,
      supersets: string[][],
      deleted: string,
      run: () => Promise<unknown>,
      shown: string[],
      restored: string[],
      after: string[],
    ];
    const EDITS: Edit[] = [
      [
        "duplicating a single slot",
        [],
        dip,
        () => choose(bench, "Duplicate"),
        [bench, bench, fly, plank],
        [bench, bench, fly, plank, dip],
        [],
      ],
      [
        "duplicating the slot a delete left alone in its Superset",
        [[bench, fly]],
        fly,
        () => choose(bench, "Duplicate"),
        [bench, bench, plank, dip],
        [bench, fly, bench, plank, dip],
        [`Superset ${bench} + ${fly}`],
      ],
      [
        "duplicating a Superset's slot",
        [[bench, fly, plank]],
        fly,
        () => choose(bench, "Duplicate"),
        [bench, bench, plank, dip],
        [bench, bench, fly, plank, dip],
        [`Superset ${bench} + ${bench} + ${fly} + ${plank}`],
      ],
      ["dragging a single slot", [], fly, () => drag(dip, -120), [dip, bench, plank], [dip, bench, fly, plank], []],
      [
        "moving a single slot with a screen reader",
        [],
        bench,
        () => nudge(dip, "decrement"),
        [fly, dip, plank],
        [bench, fly, dip, plank],
        [],
      ],
      [
        "dragging a Superset as a block",
        [[fly, plank]],
        dip,
        () => drag(`Superset ${fly} + ${plank}`, -60),
        [fly, plank, bench],
        [fly, plank, dip, bench],
        [`Superset ${fly} + ${plank}`],
      ],
      [
        "moving a Superset with a screen reader",
        [[fly, plank]],
        bench,
        () => nudge(`Superset ${fly} + ${plank}`, "increment"),
        [dip, fly, plank],
        [bench, dip, fly, plank],
        [`Superset ${fly} + ${plank}`],
      ],
      [
        "dragging a slot within a Superset",
        [[bench, fly, plank]],
        fly,
        () => drag(plank, -60),
        [plank, bench, dip],
        [plank, bench, fly, dip],
        [`Superset ${plank} + ${bench} + ${fly}`],
      ],
      [
        "moving a slot within a Superset with a screen reader",
        [[bench, fly, plank]],
        plank,
        () => nudge(bench, "increment"),
        [fly, bench, dip],
        [fly, plank, bench, dip],
        [`Superset ${fly} + ${plank} + ${bench}`],
      ],
      [
        "grouping from a slot's menu, across the hidden one",
        [],
        fly,
        () => choose(bench, "Superset with next"),
        [bench, plank, dip],
        [bench, plank, fly, dip],
        [`Superset ${bench} + ${plank}`],
      ],
      [
        "grouping the slot a delete left alone in its Superset",
        [[bench, fly]],
        fly,
        () => choose(bench, "Superset with next"),
        [bench, plank, dip],
        [bench, fly, plank, dip],
        [`Superset ${bench} + ${fly} + ${plank}`],
      ],
      [
        "extending a Superset from its own menu",
        [[bench, fly]],
        plank,
        () => choose(`${bench} + ${fly}`, "Superset with next"),
        [bench, fly, dip],
        [bench, fly, dip, plank],
        [`Superset ${bench} + ${fly} + ${dip}`],
      ],
      [
        "ungrouping",
        [[bench, fly, plank]],
        fly,
        () => choose(`${bench} + ${plank}`, "Ungroup"),
        [bench, plank, dip],
        [bench, fly, plank, dip],
        [],
      ],
      [
        "saving a Set Prescription",
        [],
        fly,
        async () => {
          await edit(bench);
          await fireEvent.changeText(screen.getByLabelText("Sets"), "5");
          await press("Save Set Prescription");
        },
        [bench, plank, dip],
        [bench, fly, plank, dip],
        [],
      ],
    ];

    it.each(EDITS)("%s keeps the Undo, which restores the slot", async (_, supersets, deleted, run, shown, restored, after) => {
      const { api, template } = setupFour();
      for (const members of supersets) {
        const ids = api.listExerciseSlots(template.id).filter((s) => members.includes(s.exerciseName!));
        api.groupSuperset(
          template.id,
          ids.map((s) => s.id),
        );
      }
      await openAt(api, `/workout-templates/${template.id}`);
      await choose(deleted, "Delete");
      await run();
      expect(screen.getByText(`Deleted ${deleted}`)).toBeTruthy();
      expectNames(shown);
      await press("Undo");
      expectNames(restored);
      expectSupersets(after);
      expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual(restored);
    });

    it("still deletes the slot when the time is up, leaving the edit", async () => {
      jest.useFakeTimers();
      try {
        const { api, template } = setupFour();
        await openAt(api, `/workout-templates/${template.id}`);
        await choose(fly, "Delete");
        await nudge(dip, "decrement");
        await act(async () => jest.advanceTimersByTime(UNDO_MS));
        expect(api.listExerciseSlots(template.id).map((s) => s.exerciseName)).toEqual([bench, dip, plank]);
        expectNames([bench, dip, plank]);
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
