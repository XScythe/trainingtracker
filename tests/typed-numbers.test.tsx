import { fireEvent, render, screen } from "@testing-library/react-native";
import EditGymProfileRoute from "../app/gym-profiles/[id]";
import EditWorkoutTemplateRoute from "../app/workout-templates/[id]/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings, type GymProfileSettings } from "../src/domain/gym-profile";
import type { WeightUnit } from "../src/domain/units";

// What is typed into a number field is what the form judges and saves: the steppers' bounds and rounding never reach it.
// Every field of both forms that have steppers, through Save.

const mockRoute = { id: "" };

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockRoute,
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useFocusEffect: () => undefined,
}));
jest.setTimeout(60000);

const LB_PER_KG = 2.2046226218;

const exercise = (id: string, loadType: LoadType): BundledExercise => ({
  id,
  name: id,
  equipment: "dumbbell",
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
const LOAD_TYPES_HERE: LoadType[] = ["external", "bodyweight", "assisted", "time", "distance"];
const newApi = () =>
  createAppDataApi(
    openTestDatabase(),
    LOAD_TYPES_HERE.map((type) => exercise(type, type)),
  );

const show = (api: AppDataApi, element: React.ReactElement) => render(<AppDataProvider api={api}>{element}</AppDataProvider>);
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const input = (label: string) => screen.getByLabelText(label);
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));

/** The Set Prescription form of one Exercise Slot, open, with what the database holds for the slot. */
const openSlot = async (loadType: LoadType, unit: WeightUnit = "kg") => {
  const api = newApi();
  api.setWeightUnit(unit);
  const template = api.addWorkoutTemplate(api.createProgram({ name: "P", goalProfile: "Hypertrophy" }).id, "Upper A");
  api.addExerciseSlot(template.id, loadType);
  mockRoute.id = template.id;
  await show(api, <EditWorkoutTemplateRoute />);
  await press(`Edit ${loadType}`);
  return { saved: () => api.listExerciseSlots(template.id)[0] };
};
const SAVE = "Save Set Prescription";
const expectRefused = async (before: unknown, saved: () => unknown) => {
  expect(screen.getByRole("button", { name: SAVE, disabled: true })).toBeTruthy();
  await press(SAVE);
  expect(saved()).toEqual(before);
};

const WHOLE_FIELDS: [LoadType, string][] = [
  ["external", "Sets"],
  ["external", "Min reps"],
  ["external", "Max reps"],
  ["time", "Min seconds"],
  ["time", "Max seconds"],
  ["external", "Target RIR"],
  ["external", "Rest (seconds)"],
];
const LOAD_FIELDS: [LoadType, string][] = [
  ["external", "Target load"],
  ["bodyweight", "Added load"],
  ["assisted", "Assistance"],
];
const EVERY_FIELD: [LoadType, string][] = [
  ...WHOLE_FIELDS,
  ["distance", "Min km"],
  ["distance", "Max km"],
  ...LOAD_FIELDS.map(([loadType, label]): [LoadType, string] => [loadType, `${label} (kg)`]),
];

describe("Set Prescription form", () => {
  it.each(WHOLE_FIELDS)("refuses a fraction for %s %s, shown as typed", async (loadType, label) => {
    const { saved } = await openSlot(loadType);
    const before = saved();
    for (const text of ["2.5", "3,5", "0.4"]) {
      await type(label, text);
      await fireEvent(input(label), "blur");
      expect(input(label)).toHaveDisplayValue(text);
      await expectRefused(before, saved);
    }
  });

  it.each(EVERY_FIELD)("refuses a negative for %s %s, never saving zero", async (loadType, label) => {
    const { saved } = await openSlot(loadType);
    const before = saved();
    for (const text of ["-1", "-0.5", " -3 "]) {
      await type(label, text);
      await expectRefused(before, saved);
      expect(input(label)).toHaveDisplayValue(text);
    }
  });

  it.each(EVERY_FIELD)("refuses what is not a number for %s %s, never keeping the value before it", async (loadType, label) => {
    const { saved } = await openSlot(loadType);
    const before = saved();
    for (const text of ["8x", "1.2.3", "1,234.5", "-", ".", "Infinity", "NaN"]) {
      await type(label, "3");
      await type(label, text);
      await fireEvent(input(label), "blur");
      expect(input(label)).toHaveDisplayValue(text);
      await expectRefused(before, saved);
    }
  });

  it("saves both distance bounds to every decimal typed", async () => {
    const { saved } = await openSlot("distance");
    await type("Min km", "0.0225");
    await type("Max km", "1,60934");
    await press(SAVE);
    expect(saved()).toMatchObject({ min: 0.0225, max: 1.60934 });
  });

  it.each(LOAD_FIELDS)("saves %s %s to every decimal typed, in kg and lb", async (loadType, label) => {
    for (const unit of ["kg", "lb"] as const) {
      const { saved } = await openSlot(loadType, unit);
      await type(`${label} (${unit})`, "22,0625");
      await press(SAVE);
      expect(saved().loadKg).toBeCloseTo(unit === "kg" ? 22.0625 : 22.0625 / LB_PER_KG, 10);
      await screen.unmount();
    }
  });

  it("saves blank optional fields as none, and refuses a blank required one", async () => {
    const { saved } = await openSlot("external");
    await type("Target RIR", "  ");
    await type("Target load (kg)", "");
    await press(SAVE);
    expect(saved()).toMatchObject({ rir: null, loadKg: null });
    await press("Edit external");
    const before = saved();
    for (const label of ["Sets", "Min reps", "Max reps", "Rest (seconds)"]) {
      await type(label, "");
      await expectRefused(before, saved);
      await type(label, "5");
    }
  });

  it("saves what a stepper writes, keeping the decimals already typed", async () => {
    const { saved } = await openSlot("distance");
    await type("Min km", "0.0225");
    await press("Increase Min km");
    await press(SAVE);
    expect(saved().min).toBe(0.5225);
  });
});

const GYM_FIELDS: [label: string, key: keyof GymProfileSettings][] = [
  ["Barbell weight", "barbellKg"],
  ["Dumbbell increment", "dumbbellIncrementKg"],
  ["Heaviest dumbbell", "dumbbellMaxKg"],
  ["Machine stack step", "machineStackStepKg"],
  ["Machine stack maximum", "machineStackMaxKg"],
];
/** The two increments, which cannot be zero: a field read as zero keeps the stored one. */
const INCREMENTS = new Set<string>(["dumbbellIncrementKg", "machineStackStepKg"]);

const openProfile = async (unit: WeightUnit = "kg") => {
  const api = newApi();
  api.setWeightUnit(unit);
  const profile = api.createGymProfile(presetSettings("commercial"));
  mockRoute.id = String(profile.id);
  await show(api, <EditGymProfileRoute />);
  return { profile, saved: () => api.listGymProfiles()[0] };
};

describe("Gym Profile form", () => {
  it.each(GYM_FIELDS)("saves %s to every decimal typed, in kg and lb", async (label, key) => {
    for (const unit of ["kg", "lb"] as const) {
      for (const [text, typed] of [
        ["1.0625", 1.0625],
        ["2,26796", 2.26796],
        ["0.00025", 0.00025],
      ] as const) {
        const { saved } = await openProfile(unit);
        await type(`${label} (${unit})`, text);
        await press("Save");
        expect(saved()[key]).toBeCloseTo(unit === "kg" ? typed : typed / LB_PER_KG, 10);
        await screen.unmount();
      }
    }
  });

  // As before the steppers: such a field reads as zero, and an increment of zero keeps the stored one.
  it.each(GYM_FIELDS)("never saves an earlier draft of %s behind what is not a weight", async (label, key) => {
    for (const text of ["8x", "1.2.3", "-5", "-"]) {
      const { profile, saved } = await openProfile();
      await type(`${label} (kg)`, "7");
      await type(`${label} (kg)`, text);
      await fireEvent(input(`${label} (kg)`), "blur");
      expect(input(`${label} (kg)`)).toHaveDisplayValue(text);
      await press("Save");
      expect(saved()[key]).toBe(INCREMENTS.has(key) ? profile[key] : 0);
      await screen.unmount();
    }
  });
});
