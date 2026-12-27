// test-inputs: assets
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { EquipmentCategory, LoadType } from "./exercise-enrichment";
import { requiredEquipmentOf, supportsExercise } from "./exercise-metadata";
import { presetSettings, type GymProfileSettings } from "./gym-profile";
import { displayToKg, shownWeight, type WeightUnit, kg } from "./units";
import { warmUpSets, warmUpsLeft, type WarmUpExercise } from "./warm-up";

/** The warm-ups for a stored working load, shown as a Session in `unit` reads it. */
const ramped = (profile: GymProfileSettings, exercise: WarmUpExercise, weight: number, unit: WeightUnit = "kg") =>
  warmUpSets(profile, exercise, { kg: kg(weight), shown: shownWeight(kg(weight), unit) }, unit);

const commercial = presetSettings("commercial");
const barbell: WarmUpExercise = { loadType: "external", equipment: "barbell", equipmentCategories: ["barbell"] };

const set = (loadKg: number, reps: number) => ({ loadKg, reps });

describe("warmUpSets, barbell", () => {
  it("ramps a heavy working load: bar × 10, then ~50% × 5, ~70% × 3, ~85% × 1, each loadable", () => {
    // 50% = 70, 70% = 98 → 97.5, 85% = 119 → 120.
    expect(ramped(commercial, barbell, 140)).toEqual([set(20, 10), set(70, 5), set(97.5, 3), set(120, 1)]);
  });

  it("ramps a medium working load", () => {
    // 30, 42 → 42.5, 51 → 50.
    expect(ramped(commercial, barbell, 60)).toEqual([set(20, 10), set(30, 5), set(42.5, 3), set(50, 1)]);
  });

  it("drops ramp steps that round to the bar or to the step before, for a light working load", () => {
    // 15 and 21 both round to the bar; only 85% = 25.5 → 25 is a step up.
    expect(ramped(commercial, barbell, 30)).toEqual([set(20, 10), set(25, 1)]);
  });

  it("keeps only the empty bar when every other step would round to it or to the working load", () => {
    expect(ramped(commercial, barbell, 22.5)).toEqual([set(20, 10)]);
  });

  it("never warms up to or past the working load", () => {
    // 85% of 27.5 rounds to 22.5, still below; a step that rounds up to the working load is dropped.
    const sets = ramped(commercial, barbell, 27.5);
    expect(sets.every((s) => s.loadKg < 27.5)).toBe(true);
    const plain = ramped({ ...commercial, plates: [{ weightKg: kg(10), pairs: 1 }] }, barbell, 40);
    // Loadable: 20 and 40; 50% = 20, 70% = 28 → 20, 85% = 34 → 40 = working load: dropped.
    expect(plain).toEqual([set(20, 10)]);
  });

  it("has no warm-ups at or below the bar", () => {
    expect(ramped(commercial, barbell, 20)).toEqual([]);
    expect(ramped(commercial, barbell, 15)).toEqual([]);
  });

  it("rounds to the loads the plates make, not to even numbers", () => {
    const odd: GymProfileSettings = { ...commercial, plates: [{ weightKg: kg(7), pairs: 2 }], barbellKg: kg(10) };
    // Loadable: 10, 24, 38. Working 38: 50% = 19 → 24 (5 away vs 9), 70% = 26.6 → 24, 85% = 32.3 → 38 = working: dropped.
    expect(ramped(odd, barbell, 38)).toEqual([set(10, 10), set(24, 5)]);
  });
});

describe("warmUpSets, other equipment", () => {
  it("ramps a dumbbell Exercise through the dumbbells the Gym Profile has, with no bar step", () => {
    const home = presetSettings("home-dumbbells");
    const dumbbell: WarmUpExercise = { loadType: "external", equipment: "dumbbell", equipmentCategories: ["dumbbell"] };
    // Dumbbells 2, 4 … 24: 50% = 12, 70% = 16.8 → 16, 85% = 20.4 → 20.
    expect(ramped(home, dumbbell, 24)).toEqual([set(12, 5), set(16, 3), set(20, 1)]);
  });

  it("rounds down when two loads are equally near", () => {
    const home = presetSettings("home-dumbbells");
    const dumbbell: WarmUpExercise = { loadType: "external", equipment: "dumbbell", equipmentCategories: ["dumbbell"] };
    // 85% of 20 = 17: 16 and 18 are equally near.
    expect(ramped(home, dumbbell, 20)).toEqual([set(10, 5), set(14, 3), set(16, 1)]);
  });

  it("ramps a machine Exercise through its stack steps", () => {
    const machine: WarmUpExercise = { loadType: "external", equipment: "machine", equipmentCategories: ["machine"] };
    // Stack 5, 10 … 100: 50, 70, 85.
    expect(ramped(commercial, machine, 100)).toEqual([set(50, 5), set(70, 3), set(85, 1)]);
  });

  it("has no suggestion when the Gym Profile can't load the Exercise's equipment", () => {
    const home = presetSettings("home-dumbbells");
    expect(ramped(home, { loadType: "external", equipment: "barbell", equipmentCategories: ["barbell"] }, 100)).toEqual([]);
    expect(ramped(commercial, { loadType: "external", equipment: "cable", equipmentCategories: ["cable"] }, 50)).toEqual([]);
    expect(ramped(commercial, { loadType: "external", equipment: null, equipmentCategories: [] }, 50)).toEqual([]);
  });
});

describe("warmUpSets, Load Types without warm-ups", () => {
  it.each(["bodyweight", "assisted", "time", "distance"] as const)("suggests none for %s Exercises", (loadType) => {
    expect(ramped(commercial, { loadType, equipment: "barbell", equipmentCategories: ["barbell"] }, 100)).toEqual([]);
  });
});

/** A ramp rises step by step and stops short of the working load, all read as the same kg. */
function rampProblems(sets: { loadKg: number }[], workingKg: number, label: string): string[] {
  const loads = sets.map((s) => s.loadKg);
  return loads.flatMap((load, i) => [
    ...(load < workingKg - 1e-6 ? [] : [`${label}: ${load} is not below ${workingKg}`]),
    ...(i === 0 || load > loads[i - 1] + 1e-6 ? [] : [`${label}: ${load} does not rise from ${loads[i - 1]}`]),
  ]);
}

const lb = (n: number) => displayToKg(n, "lb");
const lbPlates = [45, 25, 10, 5, 2.5].map((p) => ({ weightKg: lb(p), pairs: 2 }));

describe("warmUpSets, loads compared as the same kg", () => {
  it("has no ramp at the bar and an increasing, shorter ramp a little above it, for every whole lb bar from 10 to 60", () => {
    const problems: string[] = [];
    for (let bar = 10; bar <= 60; bar++) {
      const profile: GymProfileSettings = { ...commercial, barbellKg: lb(bar), plates: lbPlates };
      const atBar = ramped(profile, barbell, lb(bar));
      if (atBar.length > 0) problems.push(`${bar} lb bar at ${bar} lb has a ramp`);
      const sets = ramped(profile, barbell, lb(bar + 5));
      problems.push(...rampProblems(sets, lb(bar + 5), `${bar} lb bar at ${bar + 5} lb`));
      if (sets.filter((s) => s.reps === 10).length > 1) problems.push(`${bar} lb bar at ${bar + 5} lb repeats the bar`);
    }
    expect(problems).toEqual([]);
  });

  it("does not repeat the empty bar: a 45 lb bar at 50 lb is the bar and nothing else", () => {
    const profile: GymProfileSettings = { ...commercial, barbellKg: lb(45), plates: lbPlates };
    const sets = ramped(profile, barbell, lb(50));
    expect(sets).toHaveLength(1);
    expect(sets[0].loadKg).toBeCloseTo(lb(45), 5);
    expect(sets[0].reps).toBe(10);
  });

  it("has no ramp at the bar for a working load a float's width above it, at kg bars of 15, 20 and 25", () => {
    for (const bar of [15, 20, 25]) {
      const profile: GymProfileSettings = { ...commercial, barbellKg: kg(bar) };
      for (const working of [bar, bar + 1e-9, bar * (1 + 1e-12)]) expect(ramped(profile, barbell, working)).toEqual([]);
    }
  });

  it("has no ramp for a working load of zero, a negative one or one that is not a number", () => {
    for (const working of [0, -20, Number.NaN]) expect(ramped(commercial, barbell, working)).toEqual([]);
  });

  it("ramps strictly below the working load at a 45 lb bar for working loads of 5 to 100 lb", () => {
    const profile: GymProfileSettings = { ...commercial, barbellKg: lb(45), plates: lbPlates };
    const problems: string[] = [];
    for (let working = 5; working <= 100; working += 5)
      problems.push(...rampProblems(ramped(profile, barbell, lb(working)), lb(working), `45 lb bar at ${working} lb`));
    expect(problems).toEqual([]);
  });

  it.each([
    [
      "dumbbell",
      { loadType: "external", equipment: "dumbbell", equipmentCategories: ["dumbbell"] },
      (inc: number): GymProfileSettings => ({ ...commercial, dumbbellIncrementKg: lb(inc), dumbbellMaxKg: lb(inc * 20) }),
    ],
    [
      "machine",
      { loadType: "external", equipment: "machine", equipmentCategories: ["machine"] },
      (inc: number): GymProfileSettings => ({ ...commercial, machineStackStepKg: lb(inc), machineStackMaxKg: lb(inc * 20) }),
    ],
  ] as const)("keeps a %s ramp strictly below the working load for lb increments from 2.5 to 25", (_kind, exercise, profileFor) => {
    const problems: string[] = [];
    for (const inc of [2.5, 5, 10, 15, 20, 25]) {
      for (let n = 1; n <= 10; n++)
        problems.push(
          ...rampProblems(ramped(profileFor(inc), exercise, lb(inc * n)), lb(inc * n), `${inc} lb increments at ${inc * n} lb`),
        );
    }
    expect(problems).toEqual([]);
    // The reviewer's failing pairs: 20 lb working on 10 lb increments is no longer offered 20 lb.
    expect(ramped(profileFor(10), exercise, lb(20)).map((s) => s.reps)).toEqual([5]);
  });
});

describe("warmUpSets, a working load typed to the tenth the user reads", () => {
  const dumbbell: WarmUpExercise = { loadType: "external", equipment: "dumbbell", equipmentCategories: ["dumbbell"] };

  it("leaves out the 12 kg dumbbells before a working load typed as 26.5 lb, which they read (shrunk from a property)", () => {
    const profile: GymProfileSettings = { ...commercial, dumbbellIncrementKg: kg(4), dumbbellMaxKg: kg(12) };
    // 26.5 lb is 12.02 kg: 50% = 6.01 → 8, 70% = 8.4 → 8 again, 85% = 10.2 → 12 kg, the working load itself.
    expect(ramped(profile, dumbbell, lb(26.5), "lb")).toEqual([set(8, 5)]);
  });

  it("has no warm-up before 44.1 lb typed for the empty 20 kg bar", () => {
    expect(ramped(commercial, barbell, lb(44.1), "lb")).toEqual([]);
  });
});

/** The catalog rows that load on a bar, with their enrichment, to run the generator over every one. */
function catalogRows() {
  const exercises = JSON.parse(readFileSync("assets/free-exercise-db/exercises.json", "utf8")) as {
    id: string;
    equipment: string | null;
  }[];
  const enrichment = JSON.parse(readFileSync("assets/exercise-enrichment.json", "utf8")) as Record<
    string,
    { loadType: LoadType; equipmentCategories: EquipmentCategory[]; barTags?: string[] }
  >;
  return exercises.flatMap((e) => (enrichment[e.id] ? [{ ...enrichment[e.id], equipment: e.equipment, id: e.id }] : []));
}

describe("warmUpSets, the Equipment an Exercise effectively needs", () => {
  const rows = catalogRows().filter((r) => r.loadType === "external");
  const bars = ["barbell", "e-z curl bar"];
  const loadedWith = (r: (typeof rows)[number]) => {
    const required = requiredEquipmentOf(r);
    return required.some((t) => bars.includes(t)) || required.includes("dumbbell") || required.includes("machine");
  };
  const commercialTags = commercial.equipment;
  const profiles: Record<string, string[]> = {
    commercial: commercialTags,
    "EZ bar only": commercialTags.filter((t) => t !== "barbell"),
    "straight bar only": commercialTags.filter((t) => t !== "e-z curl bar"),
    "no other": commercialTags.filter((t) => t !== "other"),
    "no bands": commercialTags.filter((t) => t !== "bands"),
    "no bars": commercialTags.filter((t) => !bars.includes(t)),
  };

  it.each(Object.entries(profiles))("offers a ramp for exactly the supported, loadable rows at the profile: %s", (_name, equipment) => {
    const profile: GymProfileSettings = { ...commercial, equipment };
    const wrong: string[] = [];
    let offered = 0;
    for (const r of rows) {
      const expected = supportsExercise(profile, r) && loadedWith(r);
      if (ramped(profile, r, 100).length > 0 !== expected) wrong.push(`${r.id}: wanted ${expected}`);
      if (expected) offered++;
    }
    expect(wrong).toEqual([]);
    expect(offered).toBeGreaterThan(0);
  });

  it("covers the EZ-bar rows the reviewer found: 15 compatible, none for the straight-bar-only profile", () => {
    const ezOnly: GymProfileSettings = { ...commercial, equipment: profiles["EZ bar only"] };
    const straightOnly: GymProfileSettings = { ...commercial, equipment: profiles["straight bar only"] };
    const ezRows = rows.filter((r) => requiredEquipmentOf(r).includes("e-z curl bar"));
    expect(ezRows.filter((r) => ramped(ezOnly, r, 100).length > 0).length).toBe(ezRows.filter((r) => supportsExercise(ezOnly, r)).length);
    expect(ezRows.filter((r) => supportsExercise(ezOnly, r))).toHaveLength(15);
    expect(
      ezRows.filter((r) => !requiredEquipmentOf(r).includes("barbell")).filter((r) => ramped(straightOnly, r, 100).length > 0),
    ).toEqual([]);
  });

  it("applies a Custom Exercise or override's requirement the same as a bundled row", () => {
    const ezOnly: GymProfileSettings = { ...commercial, equipment: profiles["EZ bar only"] };
    const custom = { loadType: "external", equipment: null, requiredEquipment: ["e-z curl bar"] } as const;
    expect(ramped(ezOnly, custom, 60).length).toBeGreaterThan(0);
    expect(ramped({ ...commercial, equipment: profiles["straight bar only"] }, custom, 60)).toEqual([]);
    expect(ramped(commercial, { ...custom, requiredEquipment: ["barbell", "bands"] }, 60).length).toBeGreaterThan(0);
    expect(ramped({ ...commercial, equipment: profiles["no bands"] }, { ...custom, requiredEquipment: ["barbell", "bands"] }, 60)).toEqual(
      [],
    );
    expect(ramped({ ...commercial, equipment: profiles["no other"] }, { ...custom, requiredEquipment: ["barbell", "other"] }, 60)).toEqual(
      [],
    );
  });
});

describe("warmUpSets, bigger inventories", () => {
  /** CPU time, so a busy machine does not read as a slow calculation. */
  const cpuMs = (f: () => void) => {
    const before = process.cpuUsage();
    f();
    const used = process.cpuUsage(before);
    return (used.user + used.system) / 1000;
  };
  /** The longest wait a person does not notice. Stryker's instrumented code runs several times slower, so no budget there. */
  const budgetMs = process.env.STRYKER_MUTATOR_WORKER ? Infinity : 250;
  const exercises: [string, WarmUpExercise][] = [
    ["barbell", barbell],
    ["dumbbell", { loadType: "external", equipment: "dumbbell", equipmentCategories: ["dumbbell"] }],
    ["machine", { loadType: "external", equipment: "machine", equipmentCategories: ["machine"] }],
  ];
  it.each([2, 5, 6].flatMap((pairs) => exercises.map(([kind, exercise]) => [pairs, kind, exercise] as const)))(
    "ramps with %s pairs of every plate size: %s",
    (pairs, _kind, exercise) => {
      const profile: GymProfileSettings = {
        ...commercial,
        barbellKg: kg(20 + pairs / 100),
        plates: commercial.plates.map((p) => ({ ...p, pairs })),
      };
      for (const working of [100, 101, 102]) expect(cpuMs(() => ramped(profile, exercise, working))).toBeLessThan(budgetMs);
    },
  );

  it("works out only the loads of the Exercise's own equipment", () => {
    // A bar of any size with plates that would take minutes to enumerate in full: a dumbbell ramp never looks at them.
    const huge: GymProfileSettings = {
      ...commercial,
      plates: Array.from({ length: 12 }, (_, i) => ({ weightKg: kg(1 + i * 0.37), pairs: 6 })),
    };
    expect(cpuMs(() => ramped(huge, exercises[1][1], 40))).toBeLessThan(budgetMs);
    expect(cpuMs(() => ramped(huge, exercises[2][1], 100))).toBeLessThan(budgetMs);
  });
});

describe("warmUpSets, the ramp's edges", () => {
  /** A bar and one pair of plates, so the loads are the bar and the bar with them on. */
  const barAndPair = (barbellKg: number, weightKg: number): GymProfileSettings => ({
    ...commercial,
    barbellKg: kg(barbellKg),
    plates: [{ weightKg: kg(weightKg), pairs: 1 }],
  });

  it("takes a step a millionth of a kg above the one before, the precision loads are kept to, as that same load", () => {
    // Loads 16, 16.000001, 36 and more: 70% of 32 rounds to 16.000001, which is not a step up from the bar.
    const profile = {
      ...barAndPair(16, 0.0000005),
      plates: [
        { weightKg: kg(0.0000005), pairs: 1 },
        { weightKg: kg(10), pairs: 1 },
      ],
    };
    expect(ramped(profile, barbell, 32)).toEqual([set(16, 10)]);
  });

  it("has no ramp to a typed load a millionth of a kg above the bar, which is the bar", () => {
    const working = { kg: kg(20.000001), shown: 20.000001 };
    expect(warmUpSets(commercial, barbell, working, "kg")).toEqual([]);
  });

  it("has no ramp for a dumbbell Exercise while the Gym Profile's dumbbells stop at nothing", () => {
    const profile: GymProfileSettings = { ...commercial, dumbbellMaxKg: kg(0) };
    expect(ramped(profile, { loadType: "external", equipment: "dumbbell", equipmentCategories: ["dumbbell"] }, 20)).toEqual([]);
  });
});

describe("warmUpsLeft", () => {
  const ramp = [
    { loadKg: kg(20), reps: 10 },
    { loadKg: kg(50), reps: 5 },
    { loadKg: kg(70), reps: 3 },
  ];

  it("is the whole ramp before a warm-up", () => {
    expect(warmUpsLeft(ramp, [])).toEqual(ramp);
    expect(warmUpsLeft(ramp, [{ setType: "warm-up", loadKg: null }])).toEqual(ramp);
  });

  it("is what is heavier than the heaviest warm-up done", () => {
    expect(
      warmUpsLeft(ramp, [
        { setType: "warm-up", loadKg: kg(50) },
        { setType: "warm-up", loadKg: kg(20) },
      ]),
    ).toEqual(ramp.slice(2));
    expect(warmUpsLeft(ramp, [{ setType: "warm-up", loadKg: kg(80) }])).toEqual([]);
  });

  it("counts no other set", () => {
    expect(warmUpsLeft(ramp, [{ setType: "working", loadKg: kg(60) }])).toEqual(ramp);
  });
});
