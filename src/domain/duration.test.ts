import { describe, expect, it } from "vitest";
import { durationParts, durationText, spokenDuration, wholeMinutes } from "./duration";

describe("a length of time", () => {
  it.each([
    [0, "0s", "0 seconds"],
    [1, "1s", "1 second"],
    [25, "25s", "25 seconds"],
    [60, "1m", "1 minute"],
    [85, "1m 25s", "1 minute 25 seconds"],
    [120, "2m", "2 minutes"],
    [600, "10m", "10 minutes"],
    [3600, "1h", "1 hour"],
    [3900, "1h 5m", "1 hour 5 minutes"],
    [3725, "1h 2m 5s", "1 hour 2 minutes 5 seconds"],
  ])("%i seconds reads %s", (seconds, text, spoken) => {
    expect(durationText(seconds)).toBe(text);
    expect(spokenDuration(seconds)).toBe(spoken);
  });

  it("comes in parts, to draw each unit smaller than its number", () => {
    expect(durationParts(85)).toEqual([
      { count: 1, unit: "m" },
      { count: 25, unit: "s" },
    ]);
  });

  it("is in whole minutes for a Session, and in seconds before the first", () => {
    expect([0, 59, 60, 119, 3725].map(wholeMinutes)).toEqual([0, 59, 60, 60, 3720]);
  });
});
