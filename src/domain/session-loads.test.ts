/**
 * Every way a load reaches Double Progression or the warm-up panel, against what the Session shows in its unit: the expected
 * answers are worked out here from the loads each Gym Profile makes, reading nothing from the code under test.
 */
import { describe, expect, it } from "vitest";
import { presetSettings, type GymProfileSettings } from "./gym-profile";
import { helperTarget } from "./helper-target";
import { suggestProgression, type ProgressionInput } from "./progression";
import { gymProfileOf, inKg, SAME_KG, seen, type GeneratedGymProfile } from "./property-arbitraries";
import { displayToKg, enteredLoadKg, formatWeight, WEIGHT_UNITS, type WeightUnit, kg, type Kg } from "./units";
import { warmUpSets, type WarmUpExercise } from "./warm-up";

const lb = (value: number) => inKg(value, "lb");
const stack = (step: number, count: number) => ({ step: kg(step), count, beyond: 0 });
const pair = (weightKg: number, pairs = 1) => ({ weightKg: kg(weightKg), pairs });

const PROFILES: Record<string, GeneratedGymProfile> = {
  "kg sizes": gymProfileOf({ barbellKg: kg(10), plates: [pair(2.5, 2), pair(1.25)], dumbbells: stack(2.5, 8), machine: stack(5, 8) }),
  "kg bar of 20": gymProfileOf({ barbellKg: kg(20), plates: [pair(1.25), pair(10)], dumbbells: stack(2, 12), machine: stack(2.5, 10) }),
  "10 lb steps": gymProfileOf({ barbellKg: kg(lb(10)), plates: [pair(lb(5), 3)], dumbbells: stack(lb(10), 6), machine: stack(lb(10), 6) }),
  "lb sizes": gymProfileOf({
    barbellKg: kg(lb(45)),
    plates: [pair(lb(1.25)), pair(lb(5), 2)],
    dumbbells: stack(lb(5), 10),
    machine: stack(lb(2.5), 12),
  }),
  "loads under a tenth apart": gymProfileOf({
    barbellKg: kg(5),
    plates: [pair(0.01, 3)],
    dumbbells: stack(0.04, 8),
    machine: stack(0.03, 8),
  }),
};

/** A load stored in kg, however it got there: a Gym Profile load, one a little off it, or one typed in the other unit. */
const storedAround = (weight: number, unit: WeightUnit) => {
  const other: WeightUnit = unit === "kg" ? "lb" : "kg";
  return [weight, weight - 0.03, weight + 0.03, inKg(seen(weight, other), other), inKg(seen(weight, other) + 0.1, other)].filter(
    (v) => v >= 0,
  );
};

/** What is typed around a load in a unit: to the tenth it shows and its neighbours, and more precisely than a tenth. */
const typedAround = (weight: number, unit: WeightUnit) =>
  [-0.1, -0.05, -0.04, -0.01, 0, 0.01, 0.04, 0.05, 0.1]
    .map((off) => Number((seen(weight, unit) + off).toFixed(2)))
    .filter((v) => v >= 0)
    .map(String);

const PROGRESSION_PATHS = {
  barbell: { loadType: "external", requiredEquipment: ["barbell"], kind: "barbell" },
  dumbbell: { loadType: "external", requiredEquipment: ["dumbbell"], kind: "dumbbell" },
  machine: { loadType: "external", requiredEquipment: ["machine"], kind: "machine" },
  "added bodyweight load": { loadType: "bodyweight", requiredEquipment: ["body only"], kind: "dumbbell" },
} as const;

const WARM_UP_PATHS = {
  barbell: { equipment: "barbell", kind: "barbell" },
  "E-Z bar": { equipment: "e-z curl bar", kind: "barbell" },
  dumbbell: { equipment: "dumbbell", kind: "dumbbell" },
  machine: { equipment: "machine", kind: "machine" },
} as const;

const topOfRange = (
  path: (typeof PROGRESSION_PATHS)[keyof typeof PROGRESSION_PATHS],
  profile: GymProfileSettings,
  loadKg: number,
  unit: WeightUnit,
) => {
  const input: ProgressionInput = {
    loadType: path.loadType,
    requiredEquipment: path.requiredEquipment,
    prescription: { sets: 1, measure: "reps", min: 6, max: 10, rir: null, restSeconds: 90, loadKg: null },
    previous: [{ setType: "working", measure: "reps", amount: 10, loadKg: kg(loadKg), rir: null }],
    profile,
    unit,
  };
  return suggestProgression(input)!;
};

describe.each(WEIGHT_UNITS)("a Session in %s", (unit) => {
  describe.each(Object.entries(PROGRESSION_PATHS))("Double Progression on %s", (_name, path) => {
    it.each(Object.entries(PROFILES))("with %s, takes the first heavier load that reads heavier", (_profile, { profile, loads }) => {
      const wrong: string[] = [];
      for (const load of [0, ...loads[path.kind]]) {
        // What gets recorded: a typed load as the load field reads it, or a stored load left as filled.
        const recorded = [...typedAround(load, unit).map((text) => enteredLoadKg(text, unit, null)!), ...storedAround(load, unit)];
        for (const weight of recorded) {
          const heavier = loads[path.kind].find((l) => l > weight + SAME_KG && seen(l, unit) > seen(weight, unit));
          const got = topOfRange(path, profile, weight, unit);
          const right =
            heavier === undefined
              ? got.amount === 11 && got.loadKg === weight
              : got.amount === 6 && Math.abs(got.loadKg! - heavier) < SAME_KG;
          if (!right)
            wrong.push(`${weight} kg (reads ${seen(weight, unit)}) → ${got.loadKg} kg × ${got.amount}, want ${heavier ?? "no heavier"}`);
        }
      }
      expect(wrong).toEqual([]);
    });
  });

  describe.each(Object.entries(WARM_UP_PATHS))("warm-ups on %s", (_name, path) => {
    const exercise: WarmUpExercise = { loadType: "external", equipment: path.equipment, requiredEquipment: [path.equipment] };

    it.each(Object.entries(PROFILES))(
      "with %s, ramp only through loads lighter than the working number",
      (_profile, { profile, loads }) => {
        const owned = { ...profile, equipment: [...profile.equipment.filter((e) => e !== "barbell"), path.equipment] };
        const made = loads[path.kind];
        const wrong: string[] = [];
        for (const load of [0, ...made]) {
          // The panel's working load: typed in the field (a filled field reads the same), else the Set Prescription's.
          const targets = [
            ...typedAround(load, unit).map((text) => ({
              how: `${text} typed`,
              target: helperTarget(text, unit, null),
              want: { kg: inKg(Number(text), unit), shown: Number(text) },
            })),
            ...storedAround(load, unit).map((weight) => ({
              how: `field filled from ${weight} kg`,
              target: helperTarget(formatWeight(kg(weight), unit), unit, null),
              want: { kg: inKg(seen(weight, unit), unit), shown: seen(weight, unit) },
            })),
            ...storedAround(load, unit).map((weight) => ({
              how: `blank, ${weight} kg prescribed`,
              target: helperTarget("", unit, kg(weight)),
              want: { kg: weight, shown: seen(weight, unit) },
            })),
          ];
          for (const { how, target, want } of targets) {
            if (target.kind !== "load") throw new Error(how);
            const steps = path.kind === "barbell" ? [[profile.barbellKg]] : [];
            // A step halfway between two loads may go either way: which one is not what a load reads as decides.
            for (const fraction of [0.5, 0.7, 0.85]) {
              const off = (l: number) => Math.abs(l - want.kg * fraction);
              const nearest = Math.min(...made.map(off));
              steps.push(made.filter((l) => off(l) < nearest + SAME_KG));
            }
            const ramps = (made.length === 0 ? [] : steps).reduce<number[][]>(
              (soFar, choices) =>
                soFar.flatMap((ramp) =>
                  choices.map((step) => {
                    const rises = step > (ramp.at(-1) ?? 0) + SAME_KG;
                    return rises && step < want.kg - 1e-6 && seen(step, unit) < want.shown ? [...ramp, step] : ramp;
                  }),
                ),
              [[]],
            );
            const got = warmUpSets(owned, exercise, target, unit).map((s) => s.loadKg);
            if (!ramps.some((ramp) => got.length === ramp.length && got.every((weight, i) => Math.abs(weight - ramp[i]) < SAME_KG)))
              wrong.push(`${how}: ${got.join(", ")}, want ${ramps[0].join(", ")}`);
          }
        }
        expect(wrong).toEqual([]);
      },
    );
  });
});

/** The loads of one Equipment kind in a commercial gym reduced to 15 kg: nothing heavier. */
const upTo15: GymProfileSettings = {
  ...presetSettings("commercial"),
  barbellKg: kg(10),
  plates: [{ weightKg: kg(2.5), pairs: 1 }],
  dumbbellMaxKg: kg(15),
  machineStackMaxKg: kg(15),
};

describe("the loads a review reproduced", () => {
  it.each(Object.entries(PROGRESSION_PATHS))("%s: 33.06 lb logged reads 33.1 lb, so 15 kg is no increase", (_name, path) => {
    expect(topOfRange(path, upTo15, displayToKg(33.06, "lb"), "lb")).toEqual({ amount: 11, loadKg: displayToKg(33.06, "lb") });
  });

  it.each(Object.entries(PROGRESSION_PATHS))("%s: 4.5 kg stored reads 9.9 lb, so 10 lb is an increase", (_name, path) => {
    expect(topOfRange(path, PROFILES["10 lb steps"].profile, 4.5, "lb").loadKg).toBeCloseTo(lb(10), 5);
  });

  it.each(Object.entries(WARM_UP_PATHS))("%s: no warm-up reads 33.1 lb under 33.07 lb typed", (_name, path) => {
    const profile: GymProfileSettings = {
      ...upTo15,
      equipment: [path.equipment],
      barbellKg: kg(15),
      plates: [],
      dumbbellIncrementKg: kg(15),
    };
    const exercise: WarmUpExercise = { loadType: "external", equipment: path.equipment, requiredEquipment: [path.equipment] };
    const stacked = { ...profile, machineStackStepKg: kg(15) };
    expect(warmUpSets(stacked, exercise, helperTarget("33.07", "lb", null) as { kg: Kg; shown: number }, "lb")).toEqual([]);
  });

  it.each([
    ["barbell", "barbell", 44.2, 20],
    ["E-Z bar", "e-z curl bar", 44.2, 20],
    ["dumbbell", "dumbbell", 5.6, 2.5],
    ["machine", "machine", 11.1, 5],
  ] as const)("%s (%s): %s lb prescribed reads %s kg in a kg Session, so that load is no warm-up", (_name, equipment, pounds, reads) => {
    const profile = { ...presetSettings("commercial"), equipment: [equipment], dumbbellIncrementKg: kg(2.5), machineStackStepKg: kg(5) };
    const exercise: WarmUpExercise = { loadType: "external", equipment, requiredEquipment: [equipment] };
    const sets = warmUpSets(profile, exercise, helperTarget("", "kg", kg(lb(pounds))) as { kg: Kg; shown: number }, "kg");
    expect(sets.map((s) => s.loadKg)).not.toContain(reads);
  });
});

describe("further loads two units read differently", () => {
  const commercial = presetSettings("commercial");
  const barbell: WarmUpExercise = { loadType: "external", equipment: "barbell", requiredEquipment: ["barbell"] };
  const rampFor = (typed: string, unit: WeightUnit, prescriptionKg: number | null = null) =>
    warmUpSets(
      commercial,
      barbell,
      helperTarget(typed, unit, prescriptionKg === null ? null : kg(prescriptionKg)) as { kg: Kg; shown: number },
      unit,
    ).map((s) => s.loadKg);

  it.each([
    ["lb", 6, 22.5],
    ["kg", 6, 25],
  ] as const)("22.46 kg logged and read back in %s: 22.5 kg reads heavier only in lb", (unit, amount, loadKg) => {
    expect(topOfRange(PROGRESSION_PATHS.barbell, commercial, 22.46, unit)).toEqual({ amount, loadKg });
  });

  it("22.5 lb logged, then the unit switched to kg, goes up to the next load reading over 10.2 kg", () => {
    expect(topOfRange(PROGRESSION_PATHS.dumbbell, commercial, lb(22.5), "kg").loadKg).toBe(12.5);
  });

  it("steps past loads under a tenth apart to the first that reads heavier", () => {
    // 0.04 kg reads 0 and 0.08 kg reads 0.1.
    expect(topOfRange(PROGRESSION_PATHS.dumbbell, PROFILES["loads under a tenth apart"].profile, 0.04, "kg").loadKg).toBe(0.08);
    expect(topOfRange(PROGRESSION_PATHS.dumbbell, PROFILES["loads under a tenth apart"].profile, 0.08, "kg").loadKg).toBe(0.16);
  });

  it("offers the empty bar under a number typed more precisely than it reads, and not under the number it reads", () => {
    expect(rampFor("20.04", "kg")).toEqual([20]);
    expect(rampFor("", "kg", 20.04)).toEqual([]);
    expect(rampFor("44.14", "lb")).toEqual([20]);
    expect(rampFor("44.1", "lb")).toEqual([]);
    expect(rampFor("", "lb", 20.02)).toEqual([]);
  });
});
