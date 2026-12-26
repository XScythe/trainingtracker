import { describe, expect, it } from "vitest";
import { instructionSteps } from "./instruction-steps";

const texts = (step: string) => instructionSteps([step]).flatMap((s) => s.map(({ text }) => text));

describe("instruction steps", () => {
  it("puts each sentence of a step apart", () => {
    expect(texts("Stand tall. Sit down until the thighs are level! Ready? Stand up.")).toEqual([
      "Stand tall.",
      "Sit down until the thighs are level!",
      "Ready?",
      "Stand up.",
    ]);
  });

  it("splits where the space after a full stop is missing, and never inside a number or an abbreviation", () => {
    expect(texts("Keep the elbows close to the torso.This is the start.")).toEqual([
      "Keep the elbows close to the torso.",
      "This is the start.",
    ]);
    expect(texts("Move about 2.5 inches, i.e. a little, vs. the other arm.")).toEqual([
      "Move about 2.5 inches, i.e. a little, vs. the other arm.",
    ]);
  });

  it("keeps a bracketed sentence whole and marks it, and a tip, as an aside", () => {
    expect(instructionSteps(["Hold it. (Note: any stance will do.) Tip: Go slowly. Stand up."])).toEqual([
      [
        { text: "Hold it.", aside: false },
        { text: "(Note: any stance will do.)", aside: true },
        { text: "Tip: Go slowly.", aside: true },
        { text: "Stand up.", aside: false },
      ],
    ]);
  });

  it("drops a step's own number, line breaks and empty steps", () => {
    expect(instructionSteps(["6. Repeat\n  the motion.", "  ", ""])).toEqual([[{ text: "Repeat the motion.", aside: false }]]);
    expect(instructionSteps([])).toEqual([]);
  });
});
