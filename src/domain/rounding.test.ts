import { describe, expect, it } from "vitest";
import { roundToIncrement } from "./rounding";

describe("roundToIncrement", () => {
  it("rounds to the nearest loadable increment", () => {
    expect(roundToIncrement(61, 2.5)).toBe(60);
    expect(roundToIncrement(62, 2.5)).toBe(62.5);
  });

  it("rejects a non-positive increment", () => {
    expect(() => roundToIncrement(60, 0)).toThrow(RangeError);
  });
});
