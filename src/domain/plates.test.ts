import { describe, expect, it } from "vitest";
import { presetSettings, type GymProfileSettings } from "./gym-profile";
import { describePlateLoad, plateCalculator } from "./plates";
import { displayToKg } from "./units";

/** Bar 20 kg; plates (per side) 25×2, 20×2, 15×1, 10×2, 5×2, 2.5×2, 1.25×2: loads 20 to 305 kg in 2.5 kg steps. */
const commercial = presetSettings("commercial");

describe("plateCalculator", () => {
  it("shows the plates per side for an exact load, fewest plates first, heavier on ties", () => {
    // 40 kg a side is 25 + 15 or 20 + 20: two plates either way, so the heavier plate goes on first.
    expect(plateCalculator(commercial, 100)).toEqual({
      kind: "exact",
      load: {
        totalKg: 100,
        perSide: [
          { weightKg: 25, count: 1 },
          { weightKg: 15, count: 1 },
        ],
      },
    });
    expect(plateCalculator(commercial, 62.5)).toEqual({
      kind: "exact",
      load: {
        totalKg: 62.5,
        perSide: [
          { weightKg: 20, count: 1 },
          { weightKg: 1.25, count: 1 },
        ],
      },
    });
  });

  it("stacks repeated plates, never beyond the pairs owned", () => {
    expect(plateCalculator(commercial, 120)).toMatchObject({ kind: "exact", load: { perSide: [{ weightKg: 25, count: 2 }] } });
    // 140 kg is 60 kg a side; 300 kg takes nearly every plate owned (142.5 kg a side is all of them: 305 kg).
    expect(plateCalculator(commercial, 140)).toMatchObject({ kind: "exact", load: { totalKg: 140 } });
    expect(plateCalculator(commercial, 300)).toMatchObject({ kind: "exact", load: { totalKg: 300 } });
  });

  it("is exact with no plates when the target is the bar", () => {
    expect(plateCalculator(commercial, 20)).toEqual({ kind: "exact", load: { totalKg: 20, perSide: [] } });
  });

  it("names the nearest loadable loads below and above when the exact load can't be built", () => {
    expect(plateCalculator(commercial, 61)).toEqual({
      kind: "unloadable",
      below: { totalKg: 60, perSide: [{ weightKg: 20, count: 1 }] },
      above: {
        totalKg: 62.5,
        perSide: [
          { weightKg: 20, count: 1 },
          { weightKg: 1.25, count: 1 },
        ],
      },
    });
  });

  it("has nothing above a load beyond every plate owned", () => {
    const result = plateCalculator(commercial, 400);
    expect(result).toMatchObject({ kind: "unloadable", above: null, below: { totalKg: 305 } });
  });

  it("offers the bar alone above a target lighter than the bar, with nothing below", () => {
    expect(plateCalculator(commercial, 15)).toEqual({ kind: "unloadable", below: null, above: { totalKg: 20, perSide: [] } });
  });

  it("can't build anything but the bar without plates", () => {
    const noPlates: GymProfileSettings = presetSettings("blank");
    expect(plateCalculator(noPlates, 60)).toEqual({ kind: "unloadable", below: { totalKg: 20, perSide: [] }, above: null });
    expect(plateCalculator(noPlates, 20)).toMatchObject({ kind: "exact" });
  });

  it("builds a load typed in lb from plates stored in kg, and says when it can't", () => {
    // 225 lb is 102.06 kg: kg plates reach 100 kg and 102.5 kg, not it.
    expect(plateCalculator(commercial, displayToKg(225, "lb"))).toMatchObject({
      kind: "unloadable",
      below: { totalKg: 100 },
      above: { totalKg: 102.5 },
    });
    // Plates and bar entered in lb (45 lb bar, 45, 25, 10, 5 and 2.5 lb plates) reach the usual lb loads.
    const lbGym: GymProfileSettings = {
      ...presetSettings("blank"),
      barbellKg: displayToKg(45, "lb"),
      plates: [45, 25, 10, 5, 2.5].map((lb) => ({ weightKg: displayToKg(lb, "lb"), pairs: 2 })),
    };
    const result = plateCalculator(lbGym, displayToKg(225, "lb"));
    if (result.kind !== "exact") throw new Error("225 lb should be exact with lb plates");
    expect(describePlateLoad(result.load, "lb")).toBe("2 × 45 lb per side");
  });
});

describe("describePlateLoad", () => {
  it("reads in the user's unit, from plates stored in kg", () => {
    const load = {
      totalKg: 100,
      perSide: [
        { weightKg: 25, count: 1 },
        { weightKg: 15, count: 1 },
      ],
    };
    expect(describePlateLoad(load, "kg")).toBe("25 + 15 kg per side");
    expect(describePlateLoad(load, "lb")).toBe("55.12 + 33.07 lb per side");
  });

  it("keeps a 1.25 kg plate's second decimal", () => {
    expect(
      describePlateLoad(
        {
          totalKg: 62.5,
          perSide: [
            { weightKg: 20, count: 1 },
            { weightKg: 1.25, count: 1 },
          ],
        },
        "kg",
      ),
    ).toBe("20 + 1.25 kg per side");
  });

  it("says Bar only when no plates are needed", () => {
    expect(describePlateLoad({ totalKg: 20, perSide: [] }, "kg")).toBe("Bar only");
  });
});
