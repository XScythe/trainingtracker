import { fireEvent, render, screen } from "@testing-library/react-native";
import EditGymProfileRoute from "../app/(tabs)/(train)/gym-profiles/[id]";
import NewWeighInRoute from "../app/(tabs)/(body)/weigh-ins/new";
import EditWorkoutTemplateRoute from "../app/(tabs)/(train)/workout-templates/[id]/index";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { GymProfileGate } from "../src/components/GymProfileGate";
import { createAppDataApi, type AppDataApi, type BundledExercise } from "../src/data/api";
import { openTestDatabase } from "../src/data/testing";
import type { LoadType } from "../src/domain/exercise-enrichment";
import { presetSettings, type GymProfileSettings } from "../src/domain/gym-profile";
import { setPrescriptionProblems } from "../src/domain/set-prescription";
import type { WeightUnit } from "../src/domain/units";

// What is typed into a number field is what the form judges and saves: the steppers' bounds and rounding never reach it.
// What a stepper writes is bounded by its own field, so Save takes it and keeps it: every field of the three forms that have
// steppers, through Save, at each end it has.

const mockRoute = { id: "" };

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockRoute,
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }),
  useFocusEffect: () => undefined,
  Stack: { Screen: () => null },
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

/** Presses a stepper until it turns itself off; one with no end in that direction, a few times. */
const pressToTheEnd = async (stepper: string, times = 30) => {
  for (let i = 0; i < times && !screen.queryByRole("button", { name: stepper, disabled: true }); i++) await press(stepper);
};
const button = (name: string) => screen.getByRole("button", { name });
const isOff = (stepper: string) => expect(button(stepper)).toBeDisabled();

/** The Set Prescription key a form field is saved to. */
const keyOf = (label: string) =>
  label === "Sets"
    ? "sets"
    : label.startsWith("Min")
      ? "min"
      : label.startsWith("Max")
        ? "max"
        : label === "Target RIR"
          ? "rir"
          : label === "Rest (seconds)"
            ? "restSeconds"
            : "loadKg";

/** Saves the open form: what the database then holds for the field, and why Save would refuse that. */
const save = async (label: string, saved: () => unknown) => {
  expect(screen.getByRole("button", { name: SAVE, disabled: false })).toBeTruthy();
  await press(SAVE);
  const slot = saved() as Parameters<typeof setPrescriptionProblems>[0];
  return { value: slot[keyOf(label)], problems: setPrescriptionProblems(slot) };
};
/** A field's text as it saves: that number, in a prescription Save accepts. */
const written = (text: string) => ({ value: Number(text), problems: [] });

/** A range typed in first, so that each end has the other to stop at. */
const RANGES: Partial<Record<LoadType, [measure: string, min: string, max: string]>> = {
  external: ["reps", "8", "12"],
  time: ["seconds", "30", "60"],
  distance: ["km", "1", "2"],
};
const openRange = async (loadType: LoadType, [measure, min, max]: [string, string, string]) => {
  const opened = await openSlot(loadType);
  await type(`Min ${measure}`, min);
  await type(`Max ${measure}`, max);
  return opened;
};

describe("Set Prescription steppers, at the end of their field", () => {
  it.each<[LoadType, string, "Decrease" | "Increase", string]>([
    ["external", "Sets", "Decrease", "1"],
    ["external", "Min reps", "Decrease", "1"],
    ["external", "Min reps", "Increase", "12"],
    ["external", "Max reps", "Decrease", "8"],
    ["time", "Min seconds", "Decrease", "1"],
    ["time", "Min seconds", "Increase", "60"],
    ["time", "Max seconds", "Decrease", "30"],
    ["distance", "Min km", "Decrease", "0.5"],
    ["distance", "Min km", "Increase", "2"],
    ["distance", "Max km", "Decrease", "1"],
    ["external", "Target RIR", "Decrease", "0"],
    ["external", "Target RIR", "Increase", "5"],
    ["external", "Rest (seconds)", "Decrease", "0"],
    ["external", "Target load (kg)", "Decrease", "0"],
    ["bodyweight", "Added load (kg)", "Decrease", "0"],
    ["assisted", "Assistance (kg)", "Decrease", "0"],
  ])("stop %s %s on %s at %s, which saves", async (loadType, label, direction, end) => {
    const range = RANGES[loadType];
    const { saved } = range ? await openRange(loadType, range) : await openSlot(loadType);
    await pressToTheEnd(`${direction} ${label}`);
    isOff(`${direction} ${label}`);
    expect(input(label)).toHaveDisplayValue(end);
    expect(await save(label, saved)).toEqual(written(end));
  });

  it.each<[LoadType, string, string, string]>([
    ["external", "Sets", "3", "6"],
    ["external", "Max reps", "12", "15"],
    ["time", "Max seconds", "60", "75"],
    ["distance", "Max km", "2", "3.5"],
    ["external", "Rest (seconds)", "90", "135"],
    ["external", "Target load (kg)", "20", "27.5"],
  ])("raise %s %s, which has no end, from %s to %s, which saves", async (loadType, label, start, end) => {
    const range = RANGES[loadType];
    const { saved } = range ? await openRange(loadType, range) : await openSlot(loadType);
    await type(label, start);
    for (let i = 0; i < 3; i++) await press(`Increase ${label}`);
    expect(input(label)).toHaveDisplayValue(end);
    expect(await save(label, saved)).toEqual(written(end));
  });

  it.each<[LoadType, string, string]>([
    ["external", "Sets", "1"],
    ["external", "Min reps", "1"],
    ["external", "Max reps", "8"],
    ["time", "Min seconds", "1"],
    ["time", "Max seconds", "30"],
    ["distance", "Min km", "0.5"],
    ["distance", "Max km", "1"],
    ["external", "Target RIR", "0"],
    ["external", "Rest (seconds)", "0"],
    ["external", "Target load (kg)", "0"],
    ["bodyweight", "Added load (kg)", "0"],
    ["assisted", "Assistance (kg)", "0"],
  ])("write into a blank %s %s, either way, %s, which saves", async (loadType, label, end) => {
    for (const direction of ["Decrease", "Increase"]) {
      const range = RANGES[loadType];
      const { saved } = range ? await openRange(loadType, range) : await openSlot(loadType);
      await type(label, "");
      await press(`${direction} ${label}`);
      expect(input(label)).toHaveDisplayValue(end);
      expect(await save(label, saved)).toEqual(written(end));
      await screen.unmount();
    }
  });

  it.each<[LoadType, string, string]>([
    ["external", "reps", "8"],
    ["time", "seconds", "45"],
    ["distance", "km", "1.5"],
  ])("never cross the ends of an equal %s range", async (loadType, measure, both) => {
    await openRange(loadType, [measure, both, both]);
    expect(button(`Increase Min ${measure}`)).toBeDisabled();
    expect(button(`Decrease Max ${measure}`)).toBeDisabled();
  });

  it.each<[LoadType, string, string, string]>([
    ["external", "reps", "10", "5"],
    ["time", "seconds", "90", "40"],
    ["distance", "km", "3", "0.2"],
  ])("bring a %s range typed the wrong way round back with either end", async (loadType, measure, min, max) => {
    const low = await openRange(loadType, [measure, min, max]);
    isOff(`Increase Min ${measure}`);
    await press(`Decrease Min ${measure}`);
    expect(input(`Min ${measure}`)).toHaveDisplayValue(max);
    expect(await save(`Min ${measure}`, low.saved)).toEqual(written(max));
    await screen.unmount();
    const high = await openRange(loadType, [measure, min, max]);
    isOff(`Decrease Max ${measure}`);
    await press(`Increase Max ${measure}`);
    expect(input(`Max ${measure}`)).toHaveDisplayValue(min);
    expect(await save(`Max ${measure}`, high.saved)).toEqual(written(min));
  });

  it("keep a distance above zero below the step: down to the other end, never to 0", async () => {
    const { saved } = await openRange("distance", ["km", "0.1", "0.3"]);
    isOff("Decrease Min km");
    await type("Min km", "");
    await press("Decrease Min km");
    expect(input("Min km")).toHaveDisplayValue("0.3");
    expect(await save("Min km", saved)).toEqual(written("0.3"));
    await screen.unmount();
    const other = await openRange("distance", ["km", "0.2", "0.4"]);
    await press("Decrease Max km");
    isOff("Decrease Max km");
    expect(input("Max km")).toHaveDisplayValue("0.2");
    expect(await save("Max km", other.saved)).toEqual(written("0.2"));
  });

  // An end that Save would refuse bounds nothing, so it never drags the other one with it.
  it.each(["", "0", "2.5", "-3", "8x"])("ignore an other end of %j, which no range can have", async (text) => {
    await openSlot("external");
    await type("Min reps", "8");
    await type("Max reps", text);
    await press("Increase Min reps");
    expect(input("Min reps")).toHaveDisplayValue("9");
    await type("Max reps", "12");
    await type("Min reps", text);
    await pressToTheEnd("Decrease Max reps", 40);
    expect(input("Max reps")).toHaveDisplayValue("1");
  });
});

/** The text a Gym Profile's stepper ends on going down: the increments cannot be zero. */
const floorOf = (key: keyof GymProfileSettings, unit: WeightUnit) => (INCREMENTS.has(key) ? (unit === "kg" ? "0.5" : "1") : "0");
const kgOf = (text: string, unit: WeightUnit) => (unit === "kg" ? Number(text) : Number(text) / LB_PER_KG);

describe("Gym Profile steppers, at the end of their field", () => {
  it.each(GYM_FIELDS)("stop %s going down at what Save keeps, in kg and lb", async (label, key) => {
    for (const unit of ["kg", "lb"] as const) {
      const { saved } = await openProfile(unit);
      const field = `${label} (${unit})`;
      await pressToTheEnd(`Decrease ${field}`, 500);
      isOff(`Decrease ${field}`);
      expect(input(field)).toHaveDisplayValue(floorOf(key, unit));
      await press("Save");
      expect(saved()[key]).toBeCloseTo(kgOf(floorOf(key, unit), unit), 10);
      await screen.unmount();
    }
  });

  it.each(GYM_FIELDS)("write what Save keeps into a blank %s, either way", async (label, key) => {
    for (const unit of ["kg", "lb"] as const) {
      for (const direction of ["Decrease", "Increase"]) {
        const { saved } = await openProfile(unit);
        const field = `${label} (${unit})`;
        await type(field, "");
        await press(`${direction} ${field}`);
        expect(input(field)).toHaveDisplayValue(floorOf(key, unit));
        await press("Save");
        expect(saved()[key]).toBeCloseTo(kgOf(floorOf(key, unit), unit), 10);
        await screen.unmount();
      }
    }
  });

  it.each(["Dumbbell increment", "Machine stack step"])("never take a %s below its step down to zero", async (label) => {
    for (const [text, next] of [
      ["0", "0.5"],
      ["0.25", "0.75"],
      ["0.5", "1"],
    ]) {
      await openProfile();
      await type(`${label} (kg)`, text);
      isOff(`Decrease ${label} (kg)`);
      await press(`Increase ${label} (kg)`);
      expect(input(`${label} (kg)`)).toHaveDisplayValue(next);
      await screen.unmount();
    }
  });

  it.each(["kg", "lb"] as const)("stop the increments above zero in the first Gym Profile too, in %s", async (unit) => {
    const api = newApi();
    api.setWeightUnit(unit);
    await show(api, <GymProfileGate>{null}</GymProfileGate>);
    await press("Home dumbbells");
    const floor = floorOf("dumbbellIncrementKg", unit);
    for (const label of ["Dumbbell increment", "Machine stack step"]) {
      await pressToTheEnd(`Decrease ${label} (${unit})`, 500);
      expect(input(`${label} (${unit})`)).toHaveDisplayValue(floor);
    }
    await press("Save and continue");
    const [created] = api.listGymProfiles();
    expect(created.dumbbellIncrementKg).toBeCloseTo(kgOf(floor, unit), 10);
    expect(created.machineStackStepKg).toBeCloseTo(kgOf(floor, unit), 10);
  });
});

describe("Weigh-in steppers, at the end of their field", () => {
  const openWeighIn = async (unit: WeightUnit) => {
    const api = newApi();
    api.setWeightUnit(unit);
    await show(api, <NewWeighInRoute />);
    return { saved: () => api.listWeighIns().map((w) => w.weightKg) };
  };
  const field = (unit: WeightUnit) => `Weight (${unit})`;
  /** Saves the Weigh-in being entered: the weights the database then holds, in kg. */
  const saveWeighIn = async (saved: () => number[]) => {
    expect(screen.getByRole("button", { name: "Save Weigh-in", disabled: false })).toBeTruthy();
    await press("Save Weigh-in");
    return saved();
  };
  /** One Weigh-in of the weight a field's text stands for. */
  const oneOf = (text: string, unit: WeightUnit) => [expect.closeTo(kgOf(text, unit), 10)];

  it.each(["kg", "lb"] as const)("never reach a weight of zero, in %s", async (unit) => {
    for (const start of ["0.2", "0.25", "0.35"]) {
      const { saved } = await openWeighIn(unit);
      await type(field(unit), start);
      await pressToTheEnd(`Decrease ${field(unit)}`);
      isOff(`Decrease ${field(unit)}`);
      expect(input(field(unit))).toHaveDisplayValue("0.1");
      expect(await saveWeighIn(saved)).toEqual(oneOf("0.1", unit));
      await screen.unmount();
    }
  });

  it.each(["Decrease", "Increase"])("write a weight that saves into a blank field with %s", async (direction) => {
    const { saved } = await openWeighIn("kg");
    await press(`${direction} ${field("kg")}`);
    expect(input(field("kg"))).toHaveDisplayValue("0.1");
    expect(await saveWeighIn(saved)).toEqual(oneOf("0.1", "kg"));
  });

  it.each([
    ["kg", "999.95", "1000"],
    ["lb", "2203.95", "2204"],
  ] as const)("stop at the heaviest weight that saves, in %s", async (unit, start, end) => {
    const { saved } = await openWeighIn(unit);
    await type(field(unit), start);
    await press(`Increase ${field(unit)}`);
    isOff(`Increase ${field(unit)}`);
    expect(input(field(unit))).toHaveDisplayValue(end);
    expect(await saveWeighIn(saved)).toEqual(oneOf(end, unit));
  });
});
