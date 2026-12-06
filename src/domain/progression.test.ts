import { describe, expect, it } from "vitest";
import { presetSettings } from "./gym-profile";
import { suggestProgression, type PerformedSet, type ProgressionInput } from "./progression";
import type { SetPrescription } from "./set-prescription";

const prescription = (over: Partial<SetPrescription> = {}): SetPrescription => ({
  sets: 3,
  measure: "reps",
  min: 6,
  max: 10,
  rir: null,
  restSeconds: 120,
  loadKg: null,
  ...over,
});
const set = (amount: number, loadKg: number | null, over: Partial<PerformedSet> = {}): PerformedSet => ({
  setType: "working",
  amount,
  loadKg,
  rir: null,
  ...over,
});
const commercial = presetSettings("commercial");
const bench: ProgressionInput = {
  loadType: "external",
  equipment: "barbell",
  prescription: prescription(),
  previous: [],
  profile: commercial,
};
const suggest = (over: Partial<ProgressionInput>) => suggestProgression({ ...bench, ...over });

describe("Double Progression", () => {
  it("suggests nothing the first time an Exercise is performed", () => {
    expect(suggest({ previous: [] })).toBeNull();
  });

  it("suggests nothing when the last Session had only warm-up sets", () => {
    expect(suggest({ previous: [set(10, 20, { setType: "warm-up" })] })).toBeNull();
  });

  it("keeps the load and aims for one more rep than the fewest reps last time", () => {
    expect(suggest({ previous: [set(8, 60), set(7, 60), set(7, 60)] })).toEqual({ amount: 8, loadKg: 60 });
  });

  it("increases the load to the next the barbell and plates allow, at the bottom of the range, when every Hard Set hit the top", () => {
    // 60 kg is the bar and 2 × 20 kg; the smallest pair of plates added is 2 × 1.25 kg.
    expect(suggest({ previous: [set(10, 60), set(10, 60), set(10, 60)] })).toEqual({ amount: 6, loadKg: 62.5 });
  });

  it("increases a dumbbell by the Gym Profile's dumbbell step", () => {
    const home = presetSettings("home-dumbbells"); // 2 kg steps
    expect(suggest({ equipment: "dumbbell", profile: home, previous: [set(10, 16), set(10, 16)] })).toEqual({ amount: 6, loadKg: 18 });
  });

  it("increases a machine by the Gym Profile's stack step", () => {
    expect(suggest({ equipment: "machine", previous: [set(10, 50), set(10, 50)] })).toEqual({ amount: 6, loadKg: 55 });
  });

  it("treats cables as a stack and kettlebells and an E-Z bar by their kind", () => {
    expect(suggest({ equipment: "cable", previous: [set(10, 50)] })).toEqual({ amount: 6, loadKg: 55 });
    expect(suggest({ equipment: "kettlebells", previous: [set(10, 16)] })).toEqual({ amount: 6, loadKg: 17.5 });
    expect(suggest({ equipment: "e-z curl bar", previous: [set(10, 30)] })).toEqual({ amount: 6, loadKg: 32.5 });
  });

  it("keeps the load and adds a rep when the Gym Profile has no heavier load", () => {
    const home = presetSettings("home-dumbbells"); // dumbbells up to 24 kg
    expect(suggest({ equipment: "dumbbell", profile: home, previous: [set(10, 24), set(10, 24)] })).toEqual({ amount: 11, loadKg: 24 });
  });

  it("keeps the load and adds a rep when the Exercise's equipment has no load steps", () => {
    expect(suggest({ equipment: "bands", previous: [set(10, 10)] })).toEqual({ amount: 11, loadKg: 10 });
  });

  it("ignores warm-up sets, which are not Hard Sets", () => {
    const previous = [set(12, 20, { setType: "warm-up" }), set(10, 60), set(10, 60)];
    expect(suggest({ previous })).toEqual({ amount: 6, loadKg: 62.5 });
    expect(suggest({ previous: [set(5, 20, { setType: "warm-up" }), set(8, 60)] })).toEqual({ amount: 9, loadKg: 60 });
  });

  it("counts drop and failure sets as Hard Sets, at the heaviest load", () => {
    const previous = [set(8, 60), set(7, 60, { setType: "failure" }), set(12, 40, { setType: "drop" })];
    // Not every Hard Set reached the top (8, 7), so no load increase; the heaviest load's fewest reps is 7.
    expect(suggest({ previous })).toEqual({ amount: 8, loadKg: 60 });
  });

  it("without a Set Prescription there is no top of the range: it keeps the load and adds a rep", () => {
    expect(suggest({ prescription: null, previous: [set(15, 60)] })).toEqual({ amount: 16, loadKg: 60 });
  });

  describe("with RIR", () => {
    const targeted = prescription({ rir: 2 });

    it("skips the extra rep step: a set at the top with RIR at or above the target plus 2 goes straight to more load", () => {
      const previous = [set(10, 60, { rir: 4 }), set(9, 60, { rir: 4 }), set(8, 60, { rir: 4 })];
      expect(suggest({ prescription: targeted, previous })).toEqual({ amount: 6, loadKg: 62.5 });
    });

    it("keeps adding a rep when the top was hit with less RIR in reserve", () => {
      const previous = [set(10, 60, { rir: 3 }), set(9, 60, { rir: 3 }), set(8, 60, { rir: 3 })];
      expect(suggest({ prescription: targeted, previous })).toEqual({ amount: 9, loadKg: 60 });
    });

    it("does not skip when the target RIR is not set, or RIR was not recorded", () => {
      const previous = [set(10, 60, { rir: 5 }), set(9, 60, { rir: 5 })];
      expect(suggest({ prescription: prescription({ rir: null }), previous })).toEqual({ amount: 10, loadKg: 60 });
      expect(suggest({ prescription: targeted, previous: [set(10, 60), set(9, 60, { rir: 5 })] })).toEqual({ amount: 10, loadKg: 60 });
    });

    it("keeps the load and aims for the bottom of the range after missing it with RIR 0", () => {
      const previous = [set(6, 60), set(4, 60, { rir: 0 })];
      expect(suggest({ prescription: targeted, previous })).toEqual({ amount: 6, loadKg: 60 });
    });

    it("adds a rep after missing the bottom without RIR 0", () => {
      expect(suggest({ prescription: targeted, previous: [set(4, 60, { rir: 1 })] })).toEqual({ amount: 5, loadKg: 60 });
      expect(suggest({ prescription: targeted, previous: [set(4, 60)] })).toEqual({ amount: 5, loadKg: 60 });
    });

    it("still increases when every Hard Set hit the top, whatever the RIR", () => {
      expect(suggest({ prescription: targeted, previous: [set(10, 60, { rir: 0 }), set(10, 60, { rir: 0 })] })).toEqual({
        amount: 6,
        loadKg: 62.5,
      });
    });
  });

  describe("time-held Exercises", () => {
    const plank: ProgressionInput = {
      loadType: "time",
      equipment: "body only",
      prescription: prescription({ measure: "seconds", min: 30, max: 60 }),
      previous: [],
      profile: commercial,
    };

    it("progress by seconds from the fewest held, past the top of the range too", () => {
      expect(suggestProgression({ ...plank, previous: [set(40, null), set(35, null)] })).toEqual({ amount: 40, loadKg: null });
      expect(suggestProgression({ ...plank, previous: [set(60, null), set(60, null)] })).toEqual({ amount: 65, loadKg: null });
    });

    it("keep any load used", () => {
      expect(suggestProgression({ ...plank, previous: [set(45, 10)] })).toEqual({ amount: 50, loadKg: 10 });
    });
  });

  describe("bodyweight Exercises", () => {
    const pullUp: ProgressionInput = {
      loadType: "bodyweight",
      equipment: "body only",
      prescription: prescription(),
      previous: [],
      profile: commercial,
    };

    it("progress by reps first", () => {
      expect(suggestProgression({ ...pullUp, previous: [set(7, null), set(6, null)] })).toEqual({ amount: 7, loadKg: null });
    });

    it("then by added load, from none, at the bottom of the range", () => {
      expect(suggestProgression({ ...pullUp, previous: [set(10, null), set(10, null)] })).toEqual({ amount: 6, loadKg: 2.5 });
    });

    it("then by the next added load", () => {
      expect(suggestProgression({ ...pullUp, previous: [set(10, 2.5), set(10, 2.5)] })).toEqual({ amount: 6, loadKg: 5 });
    });

    it("keep adding reps when no added load is possible", () => {
      const none = presetSettings("bodyweight");
      expect(suggestProgression({ ...pullUp, profile: none, previous: [set(10, null)] })).toEqual({ amount: 11, loadKg: null });
    });
  });

  describe("assisted and distance Exercises", () => {
    it("assisted Exercises progress by reps at the same assistance", () => {
      const input: ProgressionInput = { ...bench, loadType: "assisted", equipment: "machine", previous: [set(10, 30), set(10, 30)] };
      expect(suggestProgression(input)).toEqual({ amount: 11, loadKg: 30 });
    });

    it("distance Exercises get no suggestion", () => {
      const rowing = prescription({ measure: "km", min: 1, max: 2 });
      expect(suggest({ loadType: "distance", prescription: rowing, previous: [set(2, null)] })).toBeNull();
    });
  });

  it("works in kg whatever unit the user reads: the suggestion is the same for a load entered in lb", () => {
    // 135 lb entered is stored as 61.2 kg; the suggestion stays in kg and is only converted by the caller for display.
    const kg = 135 / 2.2046226218;
    const next = suggest({ previous: [set(10, kg)] });
    expect(next).toEqual({ amount: 6, loadKg: 62.5 });
  });
});
