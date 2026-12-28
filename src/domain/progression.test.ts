import { describe, expect, it } from "vitest";
import exercises from "../../assets/free-exercise-db/exercises.json";
import enrichments from "../../assets/exercise-enrichment.json";
import type { ExerciseEnrichment } from "./exercise-enrichment";
import { requiredEquipmentOf } from "./exercise-metadata";
import { presetSettings } from "./gym-profile";
import {
  carryLoad,
  isSameKind,
  setPrefill,
  storedSetOf,
  suggestProgression,
  type PerformedSet,
  type ProgressionInput,
} from "./progression";
import { type SetPrescription, measured, type Measure } from "./set-prescription";
import { displayToKg, kg, type Kg, km } from "./units";

/** What a test says differently of a Set Prescription, its range in plain numbers of the measure it names. */
type Over = Partial<Omit<SetPrescription, "measure" | "min" | "max">> & { measure?: Measure; min?: number; max?: number };

const prescription = ({ measure = "reps", min = 6, max = 10, ...over }: Over = {}): SetPrescription => ({
  sets: 3,
  ...measured(measure, { min, max }),
  rir: null,
  restSeconds: 120,
  loadKg: null,
  ...over,
});
const set = (amount: number, loadKg: Kg | null, over: Partial<Omit<PerformedSet, "measure" | "amount">> = {}): PerformedSet => ({
  setType: "working",
  measure: "reps",
  amount,
  loadKg,
  rir: null,
  ...over,
});
const commercial = presetSettings("commercial");
const bench: ProgressionInput = {
  loadType: "external",
  requiredEquipment: ["barbell"],
  prescription: prescription(),
  previous: [],
  profile: commercial,
  unit: "kg",
};
const suggest = (over: Partial<ProgressionInput>) => suggestProgression({ ...bench, ...over });

describe("Double Progression", () => {
  it("suggests nothing the first time an Exercise is performed", () => {
    expect(suggest({ previous: [] })).toBeNull();
  });

  it("suggests nothing when the last Session had only warm-up sets", () => {
    expect(suggest({ previous: [set(10, kg(20), { setType: "warm-up" })] })).toBeNull();
  });

  it("keeps the load and aims for one more rep than the fewest reps last time", () => {
    expect(suggest({ previous: [set(8, kg(60)), set(7, kg(60)), set(7, kg(60))] })).toEqual({ amount: 8, loadKg: 60 });
  });

  it("increases the load to the next the barbell and plates allow, at the bottom of the range, when every Hard Set hit the top", () => {
    // 60 kg is the bar and 2 × 20 kg; the smallest pair of plates added is 2 × 1.25 kg.
    expect(suggest({ previous: [set(10, kg(60)), set(10, kg(60)), set(10, kg(60))] })).toEqual({ amount: 6, loadKg: 62.5 });
  });

  it("increases a dumbbell by the Gym Profile's dumbbell step", () => {
    const home = presetSettings("home-dumbbells"); // 2 kg steps
    expect(suggest({ requiredEquipment: ["dumbbell"], profile: home, previous: [set(10, kg(16)), set(10, kg(16))] })).toEqual({
      amount: 6,
      loadKg: 18,
    });
  });

  it("increases a machine by the Gym Profile's stack step", () => {
    expect(suggest({ requiredEquipment: ["machine"], previous: [set(10, kg(50)), set(10, kg(50))] })).toEqual({ amount: 6, loadKg: 55 });
  });

  describe("which configured load source an increment comes from: the effective requirement, not the listing", () => {
    // Dumbbells in 2 kg steps, plates in 2.5 kg jumps from a 20 kg bar, a 5 kg machine stack: at 31 kg each source differs.
    const profile = { ...commercial, dumbbellIncrementKg: kg(2) };
    const progress = (requiredEquipment: string[], loadKg = kg(31), over: Partial<ProgressionInput> = {}) =>
      suggest({ requiredEquipment, profile, previous: [set(10, loadKg)], ...over });
    const keeps = { amount: 11, loadKg: 31 };

    it.each<[string[], { amount: number; loadKg: number }]>([
      [["barbell"], { amount: 6, loadKg: 32.5 }],
      [["bands", "barbell"], { amount: 6, loadKg: 32.5 }],
      [["barbell", "other"], { amount: 6, loadKg: 32.5 }],
      [["barbell", "e-z curl bar"], { amount: 6, loadKg: 32.5 }],
      [["barbell", "e-z curl bar", "other"], { amount: 6, loadKg: 32.5 }],
      [["dumbbell"], { amount: 6, loadKg: 32 }],
      [["dumbbell", "other"], { amount: 6, loadKg: 32 }],
      [["machine"], { amount: 6, loadKg: 35 }],
      [["machine", "pull-up bar"], { amount: 6, loadKg: 35 }],
      // E-Z bar only: the profile configures no E-Z bar weight, and the barbell's bar and plates are not its.
      [["e-z curl bar"], keeps],
      [["e-z curl bar", "other"], keeps],
      [["bands", "e-z curl bar"], keeps],
      // Cable stacks and kettlebells have no configured steps; the machine stack and dumbbell steps are not theirs.
      [["cable"], keeps],
      [["cable", "other"], keeps],
      [["kettlebells"], keeps],
      [["bands", "kettlebells"], keeps],
      // Two configured sources: which one the load came from is unknown.
      [["barbell", "dumbbell"], keeps],
      [["dumbbell", "machine"], keeps],
      [["barbell", "machine"], keeps],
      // A configured source beside one with no steps is as ambiguous.
      [["cable", "machine"], keeps],
      [["dumbbell", "kettlebells"], keeps],
      // Nothing that carries load.
      [[], keeps],
      [["bands"], keeps],
      [["other"], keeps],
      [["pull-up bar"], keeps],
      [["exercise ball"], keeps],
      [["medicine ball"], keeps],
    ])("%j goes %j", (required, expected) => {
      expect(progress(required)).toEqual(expected);
    });

    it("uses a source only when the Gym Profile ticks it: a barbell Exercise on a profile with only an E-Z bar has no steps", () => {
      expect(progress(["barbell"], kg(31), { profile: { ...profile, equipment: ["e-z curl bar"] } })).toEqual(keeps);
      expect(progress(["e-z curl bar"], kg(31), { profile: { ...profile, equipment: ["e-z curl bar"] } })).toEqual(keeps);
      expect(progress(["cable"], kg(31), { profile: { ...profile, equipment: ["cable"] } })).toEqual(keeps);
      expect(progress(["kettlebells"], kg(31), { profile: { ...profile, equipment: ["kettlebells"] } })).toEqual(keeps);
      expect(progress(["barbell"], kg(31), { profile: { ...profile, equipment: ["barbell"] } })).toEqual({ amount: 6, loadKg: 32.5 });
    });

    it("does not mix the sources up in a profile that ticks them all, for a load at the top of one's range", () => {
      // 50 kg is the dumbbells' top, but not the plates' or the stack's.
      expect(progress(["dumbbell"], kg(50))).toEqual({ amount: 11, loadKg: 50 });
      expect(progress(["barbell"], kg(50))).toEqual({ amount: 6, loadKg: 52.5 });
      expect(progress(["machine"], kg(50))).toEqual({ amount: 6, loadKg: 55 });
    });
  });

  describe("across the bundled catalog", () => {
    // Every (requirement, Load Type external) pattern the catalog has, with the source its increment must come from, checked by hand.
    // The profile's sources give 31 kg a distinct next load: plates 32.5, dumbbells 32, machine stack 35, none keeps 31.
    const sources = {
      plates: { amount: 6, loadKg: 32.5 },
      dumbbell: { amount: 6, loadKg: 32 },
      stack: { amount: 6, loadKg: 35 },
      none: { amount: 11, loadKg: 31 },
    };
    const byRequirement: Record<string, keyof typeof sources> = {
      bands: "none",
      "bands+barbell": "plates",
      barbell: "plates",
      "barbell+e-z curl bar": "plates",
      "barbell+e-z curl bar+other": "plates",
      "barbell+other": "plates",
      "bands+e-z curl bar": "none",
      cable: "none",
      dumbbell: "dumbbell",
      "e-z curl bar": "none",
      "e-z curl bar+other": "none",
      "exercise ball": "none",
      kettlebells: "none",
      machine: "stack",
      "medicine ball": "none",
      "bands+other": "none",
      other: "none",
      "pull-up bar": "none",
    };
    const profile = { ...commercial, dumbbellIncrementKg: kg(2) };
    const catalog = (exercises as { id: string; equipment: string | null }[])
      .map((e) => ({ ...e, ...(enrichments as Record<string, ExerciseEnrichment>)[e.id] }))
      .filter((e) => e.loadType === "external");

    it("every external-weight Exercise takes its increment from the source its requirement names", () => {
      const wrong = catalog
        .filter((e) => {
          const required = requiredEquipmentOf(e);
          const expected = sources[byRequirement[required.join("+")] ?? "none"];
          return (
            JSON.stringify(suggest({ requiredEquipment: required, profile, previous: [set(10, kg(31))] })) !== JSON.stringify(expected)
          );
        })
        .map((e) => e.id);
      expect(wrong).toEqual([]);
    });

    it("has no requirement pattern the table does not decide", () => {
      const patterns = new Set(catalog.map((e) => requiredEquipmentOf(e).join("+")));
      expect([...patterns].filter((p) => !(p in byRequirement) && p !== "")).toEqual([]);
    });

    it("covers the cable-only, kettlebell-only and E-Z-only Exercises that were wrongly given steps", () => {
      const only = (tag: string) =>
        catalog.filter(
          (e) => requiredEquipmentOf(e).every((t) => t === tag || t === "other" || t === "bands") && requiredEquipmentOf(e).includes(tag),
        );
      expect(only("cable")).toHaveLength(81);
      expect(only("kettlebells")).toHaveLength(55);
      expect(only("e-z curl bar").length).toBeGreaterThan(0);
    });
  });

  it("keeps the load and adds a rep when the Gym Profile has no heavier load", () => {
    const home = presetSettings("home-dumbbells"); // dumbbells up to 24 kg
    expect(suggest({ requiredEquipment: ["dumbbell"], profile: home, previous: [set(10, kg(24)), set(10, kg(24))] })).toEqual({
      amount: 11,
      loadKg: 24,
    });
  });

  it("keeps the load and adds a rep when the Exercise's equipment has no load steps", () => {
    expect(suggest({ requiredEquipment: ["bands"], previous: [set(10, kg(10))] })).toEqual({ amount: 11, loadKg: 10 });
  });

  it("ignores warm-up sets, which are not Hard Sets", () => {
    const previous = [set(12, kg(20), { setType: "warm-up" }), set(10, kg(60)), set(10, kg(60))];
    expect(suggest({ previous })).toEqual({ amount: 6, loadKg: 62.5 });
    expect(suggest({ previous: [set(5, kg(20), { setType: "warm-up" }), set(8, kg(60))] })).toEqual({ amount: 9, loadKg: 60 });
  });

  it("counts drop and failure sets as Hard Sets, at the heaviest load", () => {
    const previous = [set(8, kg(60)), set(7, kg(60), { setType: "failure" }), set(12, kg(40), { setType: "drop" })];
    // Not every Hard Set reached the top (8, 7), so no load increase; the heaviest load's fewest reps is 7.
    expect(suggest({ previous })).toEqual({ amount: 8, loadKg: 60 });
  });

  it("without a Set Prescription there is no top of the range: it keeps the load and adds a rep", () => {
    expect(suggest({ prescription: null, previous: [set(15, kg(60))] })).toEqual({ amount: 16, loadKg: 60 });
  });

  describe("with RIR", () => {
    const targeted = prescription({ rir: 2 });

    it("skips the extra rep step: a set at the top with RIR at or above the target plus 2 goes straight to more load", () => {
      const previous = [set(10, kg(60), { rir: 4 }), set(9, kg(60), { rir: 4 }), set(8, kg(60), { rir: 4 })];
      expect(suggest({ prescription: targeted, previous })).toEqual({ amount: 6, loadKg: 62.5 });
    });

    it("keeps adding a rep when the top was hit with less RIR in reserve", () => {
      const previous = [set(10, kg(60), { rir: 3 }), set(9, kg(60), { rir: 3 }), set(8, kg(60), { rir: 3 })];
      expect(suggest({ prescription: targeted, previous })).toEqual({ amount: 9, loadKg: 60 });
    });

    it("does not skip when the target RIR is not set, or RIR was not recorded", () => {
      const previous = [set(10, kg(60), { rir: 5 }), set(9, kg(60), { rir: 5 })];
      expect(suggest({ prescription: prescription({ rir: null }), previous })).toEqual({ amount: 10, loadKg: 60 });
      expect(suggest({ prescription: targeted, previous: [set(10, kg(60)), set(9, kg(60), { rir: 5 })] })).toEqual({
        amount: 10,
        loadKg: 60,
      });
    });

    it("keeps the load and aims for the bottom of the range after missing it with RIR 0", () => {
      const previous = [set(6, kg(60)), set(4, kg(60), { rir: 0 })];
      expect(suggest({ prescription: targeted, previous })).toEqual({ amount: 6, loadKg: 60 });
    });

    it("adds a rep after missing the bottom without RIR 0", () => {
      expect(suggest({ prescription: targeted, previous: [set(4, kg(60), { rir: 1 })] })).toEqual({ amount: 5, loadKg: 60 });
      expect(suggest({ prescription: targeted, previous: [set(4, kg(60))] })).toEqual({ amount: 5, loadKg: 60 });
    });

    it("still increases when every Hard Set hit the top, whatever the RIR", () => {
      expect(suggest({ prescription: targeted, previous: [set(10, kg(60), { rir: 0 }), set(10, kg(60), { rir: 0 })] })).toEqual({
        amount: 6,
        loadKg: 62.5,
      });
    });
  });

  describe("the RIR rules read the sets at the load they would act on", () => {
    const targeted = prescription({ rir: 2 });
    // [requirement or Load Type, heaviest load, lighter load, the next load up from the heaviest or null when the source has no steps]
    const families: [string, Partial<ProgressionInput>, number, number | null, number | null][] = [
      ["barbell", { requiredEquipment: ["barbell"] }, 60, 40, 62.5],
      ["dumbbell", { requiredEquipment: ["dumbbell"] }, 20, 10, 22.5],
      ["machine", { requiredEquipment: ["machine"] }, 50, 30, 55],
      ["e-z curl bar", { requiredEquipment: ["e-z curl bar"] }, 30, 20, null],
      ["kettlebells", { requiredEquipment: ["kettlebells"] }, 16, 8, null],
      ["cable", { requiredEquipment: ["cable"] }, 40, 20, null],
      ["weighted bodyweight", { loadType: "bodyweight", requiredEquipment: ["pull-up bar"] }, 10, 5, 12.5],
      ["bodyweight, lighter set unweighted", { loadType: "bodyweight", requiredEquipment: [] }, 10, null, 12.5],
    ];
    const lighterTypes = ["working", "drop", "failure"] as const;
    const cases = families.flatMap((f) => lighterTypes.map((t) => [...f, t] as const));

    for (const [name, over, heavy, light, , type] of cases) {
      it(`${name}: a top-of-range RIR result at a lighter ${type} load does not move the heavier load up`, () => {
        const previous = [set(8, kg(heavy), { rir: 2 }), set(10, light === null ? null : kg(light), { rir: 4, setType: type })];
        expect(suggest({ ...over, prescription: targeted, previous })).toEqual({ amount: 9, loadKg: heavy });
      });
    }

    for (const [name, over, heavy, light, next, type] of cases) {
      it(`${name}: the same RIR result at the heaviest load still takes the ${type}-set history's load increase`, () => {
        const previous = [set(10, kg(heavy), { rir: 4 }), set(8, light === null ? null : kg(light), { rir: 2, setType: type })];
        expect(suggest({ ...over, prescription: targeted, previous })).toEqual(
          next === null ? { amount: 11, loadKg: heavy } : { amount: 6, loadKg: next },
        );
      });
    }

    for (const [name, over, heavy, light, , type] of cases) {
      it(`${name}: missing the bottom with RIR 0 at a lighter ${type} load does not make the heavier load aim for the bottom`, () => {
        const previous = [set(4, kg(heavy), { rir: 1 }), set(3, light === null ? null : kg(light), { rir: 0, setType: type })];
        expect(suggest({ ...over, prescription: targeted, previous })).toEqual({ amount: 5, loadKg: heavy });
      });
    }

    for (const [name, over, heavy, light, , type] of cases) {
      it(`${name}: missing the bottom with RIR 0 at the heaviest load, with a ${type} set lighter, aims for the bottom`, () => {
        const previous = [set(4, kg(heavy), { rir: 0 }), set(9, light === null ? null : kg(light), { rir: 3, setType: type })];
        expect(suggest({ ...over, prescription: targeted, previous })).toEqual({ amount: 6, loadKg: heavy });
      });
    }

    it("looks only at the heaviest load's sets whatever order they were recorded in", () => {
      const previous = [set(10, kg(40), { rir: 4, setType: "drop" }), set(8, kg(60), { rir: 2 }), set(10, kg(40), { rir: 4 })];
      expect(suggest({ prescription: targeted, previous })).toEqual({ amount: 9, loadKg: 60 });
    });

    it("does not count a recorded warm-up at a lighter load as RIR evidence either", () => {
      const previous = [set(10, kg(20), { rir: 5, setType: "warm-up" }), set(8, kg(60), { rir: 2 })];
      expect(suggest({ prescription: targeted, previous })).toEqual({ amount: 9, loadKg: 60 });
    });
  });

  describe("a load typed to the tenth the user reads is the Gym Profile load that reads so", () => {
    it("does not raise 4.5 kg to the 10 lb dumbbell that also reads 4.5 kg (shrunk from a property)", () => {
      const profile = { ...commercial, dumbbellIncrementKg: displayToKg(10, "lb"), dumbbellMaxKg: displayToKg(40, "lb") };
      expect(
        suggest({ requiredEquipment: ["dumbbell"], profile, prescription: prescription({ min: 1, max: 1 }), previous: [set(1, kg(4.5))] }),
      )
        // 20 lb, the dumbbell after the one just lifted.
        .toEqual({ amount: 1, loadKg: 9.071847 });
    });

    it("raises 49.6 lb typed for 22.5 kg of plates to 25 kg, not to 22.5 kg again", () => {
      expect(suggest({ unit: "lb", previous: [set(10, displayToKg(49.6, "lb"))] })).toEqual({ amount: 6, loadKg: 25 });
    });

    it("keeps adding reps when the heaviest load there is reads as the one typed", () => {
      const home = presetSettings("home-dumbbells"); // dumbbells up to 24 kg, which reads 52.9 lb
      const typed = displayToKg(52.9, "lb");
      expect(suggest({ unit: "lb", requiredEquipment: ["dumbbell"], profile: home, previous: [set(10, typed)] })).toEqual({
        amount: 11,
        loadKg: typed,
      });
    });
  });

  describe("time-held Exercises", () => {
    const plank: ProgressionInput = {
      loadType: "time",
      requiredEquipment: [],
      prescription: prescription({ measure: "seconds", min: 30, max: 60 }),
      previous: [],
      profile: commercial,
      unit: "kg",
    };

    it("progress by seconds from the fewest held, past the top of the range too", () => {
      expect(suggestProgression({ ...plank, previous: [set(40, null), set(35, null)] })).toEqual({ amount: 40, loadKg: null });
      expect(suggestProgression({ ...plank, previous: [set(60, null), set(60, null)] })).toEqual({ amount: 65, loadKg: null });
    });

    it("keep any load used", () => {
      expect(suggestProgression({ ...plank, previous: [set(45, kg(10))] })).toEqual({ amount: 50, loadKg: 10 });
    });
  });

  describe("bodyweight Exercises", () => {
    const pullUp: ProgressionInput = {
      loadType: "bodyweight",
      requiredEquipment: [],
      prescription: prescription(),
      previous: [],
      profile: commercial,
      unit: "kg",
    };

    it("progress by reps first", () => {
      expect(suggestProgression({ ...pullUp, previous: [set(7, null), set(6, null)] })).toEqual({ amount: 7, loadKg: null });
    });

    it("then by added load, from none, at the bottom of the range", () => {
      expect(suggestProgression({ ...pullUp, previous: [set(10, null), set(10, null)] })).toEqual({ amount: 6, loadKg: 2.5 });
    });

    it("then by the next added load", () => {
      expect(suggestProgression({ ...pullUp, previous: [set(10, kg(2.5)), set(10, kg(2.5))] })).toEqual({ amount: 6, loadKg: 5 });
    });

    it("keep adding reps when no added load is possible", () => {
      const none = presetSettings("bodyweight");
      expect(suggestProgression({ ...pullUp, profile: none, previous: [set(10, null)] })).toEqual({ amount: 11, loadKg: null });
    });
  });

  describe("assisted and distance Exercises", () => {
    it("assisted Exercises progress by reps at the same assistance", () => {
      const input: ProgressionInput = {
        ...bench,
        loadType: "assisted",
        requiredEquipment: ["machine"],
        previous: [set(10, kg(30)), set(10, kg(30))],
      };
      expect(suggestProgression(input)).toEqual({ amount: 11, loadKg: 30 });
    });

    it("distance Exercises get no suggestion", () => {
      const rowing = prescription({ measure: "km", min: 1, max: 2 });
      expect(
        suggest({ loadType: "distance", prescription: rowing, previous: [{ ...set(2, null), measure: "km", amount: km(2) }] }),
      ).toBeNull();
    });
  });

  it("works in kg whatever unit the user reads: the suggestion is the same for a load entered in lb", () => {
    // 135 lb entered is stored as 61.2 kg; the suggestion stays in kg and is only converted by the caller for display.
    const kilos = 135 / 2.2046226218;
    const next = suggest({ previous: [set(10, kg(kilos))] });
    expect(next).toEqual({ amount: 6, loadKg: 62.5 });
  });
});

describe("Double Progression after missing the bottom of the range", () => {
  it("aims for the bottom only when a set that missed it had RIR 0, not one that reached it", () => {
    expect(suggest({ previous: [set(4, kg(60), { rir: 1 }), set(6, kg(60), { rir: 0 })] })).toEqual({ amount: 5, loadKg: 60 });
  });
});

describe("what a set about to be logged starts from", () => {
  const external = { loadType: "external", measure: "reps" } as const;
  const suggestion = { amount: 9, loadKg: kg(62.5) };
  const previous = { amount: 8, loadKg: kg(60), ...external };
  const justLogged = { measure: "reps", amount: 7, loadKg: kg(55) } as const;

  it("is the Progression Suggestion, else the previous set, else the one just logged", () => {
    expect(setPrefill({ suggestion, previous, justLogged, ...external })).toEqual({ ...suggestion, measure: "reps" });
    expect(setPrefill({ suggestion: null, previous, justLogged, ...external })).toEqual({ measure: "reps", amount: 8, loadKg: 60 });
    expect(setPrefill({ suggestion: null, previous: null, justLogged, ...external })).toEqual(justLogged);
    expect(setPrefill({ suggestion: null, previous: null, justLogged: null, ...external })).toBeNull();
  });

  it.each([
    ["another Load Type", { ...previous, loadType: "assisted" } as const],
    ["another measure", { ...previous, measure: "seconds" } as const],
  ])("never takes a previous set of %s", (_, other) => {
    expect(isSameKind(other, external)).toBe(false);
    expect(setPrefill({ suggestion: null, previous: other, justLogged: null, ...external })).toBeNull();
  });

  it.each([
    ["reps", "external", 8],
    ["seconds", "time", 45],
    ["km", "distance", 2.5],
  ] as const)("fills a row with an amount that still counts %s", (measure, loadType, amount) => {
    const stored = { loadKg: null, ...measured(measure, { amount }) };
    const saved = { ...stored, note: "grip" };
    expect(storedSetOf(saved)).toEqual(stored);
    const now = { loadType, measure };
    expect(setPrefill({ suggestion: null, previous: { ...stored, loadType }, justLogged: null, ...now })).toEqual(stored);
    expect(setPrefill({ suggestion: null, previous: null, justLogged: stored, ...now })).toEqual(stored);
  });

  it("takes no stored amount that does not say what it counts", () => {
    const uncounted = { amount: 2.5, loadKg: null };
    const nothing = { suggestion: null, previous: null, loadType: "distance", measure: "km" } as const;
    // @ts-expect-error a stored set's amount carries its measure, so that a distance stays in km
    expect(setPrefill({ ...nothing, justLogged: uncounted })).toEqual(uncounted);
  });
});

describe("carryLoad", () => {
  const at = (load: number | null) => ({ measure: "reps", amount: 8, loadKg: load === null ? null : kg(load) }) as const;
  const done = (prefilled: number | null, load: number | null) => ({
    prefilledKg: prefilled === null ? null : kg(prefilled),
    loadKg: load === null ? null : kg(load),
  });

  it("gives a set planned with the changed load the load it was changed to, and leaves its reps", () => {
    expect(carryLoad(at(60), [done(60, 65)])).toEqual(at(65));
  });

  it("leaves a set planned with another load as it is", () => {
    expect(carryLoad(at(50), [done(60, 65)])).toEqual(at(50));
  });

  it("goes by the last set done, also back to the planned load", () => {
    expect(carryLoad(at(60), [done(60, 65), done(60, 62.5)])).toEqual(at(62.5));
    expect(carryLoad(at(60), [done(60, 65), done(60, 60)])).toEqual(at(60));
  });

  it("carries a load added to a set that had none, and one taken off", () => {
    expect(carryLoad(at(null), [done(null, 5)])).toEqual(at(5));
    expect(carryLoad(at(5), [done(5, null)])).toEqual(at(null));
  });

  it("changes nothing before a set was done, and fills nothing from nothing", () => {
    expect(carryLoad(at(60), [])).toEqual(at(60));
    expect(carryLoad(null, [done(null, 5)])).toBeNull();
  });
});
