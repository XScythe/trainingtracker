import { describe, expect, it } from "vitest";
import { cardioLogProblems, formatDuration, INTENSITIES, type CardioLogInput } from "./cardio-log";
import { km } from "./units";

const cardioLog = (overrides: Partial<CardioLogInput> = {}): CardioLogInput => ({
  durationSeconds: 1800,
  distanceKm: km(5),
  intensity: "moderate",
  ...overrides,
});

describe("cardioLogProblems", () => {
  it("accepts a duration with a distance and an intensity, at every intensity", () => {
    expect(INTENSITIES).toEqual(["easy", "moderate", "vigorous"]);
    for (const intensity of INTENSITIES) expect(cardioLogProblems(cardioLog({ intensity }))).toEqual([]);
  });

  it("takes the distance as optional", () => {
    expect(cardioLogProblems(cardioLog({ distanceKm: null }))).toEqual([]);
  });

  it("needs a duration of whole seconds from 1", () => {
    for (const durationSeconds of [0, -60, 90.5, Number.NaN]) {
      expect(cardioLogProblems(cardioLog({ durationSeconds }))).toEqual(["duration must be a whole number of seconds from 1"]);
    }
    expect(cardioLogProblems(cardioLog({ durationSeconds: 1 }))).toEqual([]);
  });

  it("needs a distance, when given, above 0 km", () => {
    for (const distanceKm of [0, -1, Number.NaN]) {
      expect(cardioLogProblems(cardioLog({ distanceKm: km(distanceKm) }))).toEqual(["distance must be above 0 km"]);
    }
    expect(cardioLogProblems(cardioLog({ distanceKm: km(0.1) }))).toEqual([]);
  });

  it("needs a known intensity", () => {
    expect(cardioLogProblems(cardioLog({ intensity: "brutal" as never }))).toEqual(["unknown intensity: brutal"]);
  });

  it("reports every problem at once", () => {
    expect(cardioLogProblems(cardioLog({ durationSeconds: 0, distanceKm: km(0), intensity: "x" as never }))).toHaveLength(3);
  });
});

describe("formatDuration", () => {
  it("reads whole minutes as minutes, otherwise as minutes and seconds", () => {
    expect(formatDuration(1500)).toBe("25 min");
    expect(formatDuration(60)).toBe("1 min");
    expect(formatDuration(1530)).toBe("25 min 30 s");
    expect(formatDuration(65)).toBe("1 min 5 s");
    expect(formatDuration(45)).toBe("45 s");
    expect(formatDuration(0)).toBe("0 min");
    expect(formatDuration(3720)).toBe("62 min");
  });
});
