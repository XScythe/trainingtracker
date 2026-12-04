import { describe, expect, test } from "bun:test";
import { factorySpend } from "./spend";

describe("factorySpend", () => {
  test("sums factory sessions per step, subagents included, rounds folded together", () => {
    const spend = factorySpend(
      [
        { id: "a", title: "tt-review: review-1", cost: 0.5, time: { created: 100 } },
        { id: "a1", parentID: "a", title: "Standards", cost: 0.25, time: { created: 101 } },
        { id: "b", title: "tt-review: review-2", cost: 0.25, time: { created: 200 } },
        { id: "c", title: "tt-implement: implement", cost: 1, time: { created: 150 } },
        { id: "d", title: "Somebody's chat", cost: 9, time: { created: 150 } },
        { id: "e", title: "tt-review: rework-1", cost: 3, time: { created: 10 } },
      ],
      50,
    );
    expect(spend).toEqual({ totalUsd: 2, byStep: { "tt-review: review": 1, "tt-implement: implement": 1 } });
  });
});
