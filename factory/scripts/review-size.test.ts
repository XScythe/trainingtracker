import { describe, expect, test } from "bun:test";
import { classifyReviewSize } from "./review-size";

const rules = { protectedPaths: ["factory/", ".github/", "package.json"], lightMaxChangedLines: 30 };

describe("classifyReviewSize", () => {
  test("a small change outside protected paths is light", () => {
    expect(classifyReviewSize({ files: ["src/domain/sets.ts"], changedLines: 12 }, rules)).toEqual({
      light: true,
      reason: "12 changed lines",
    });
  });

  test("a docs-only change is light at any size", () => {
    expect(classifyReviewSize({ files: ["docs/research/x.md", "README.md"], changedLines: 400 }, rules).light).toBe(true);
  });

  test("a one-line change to a protected path gets the full review", () => {
    expect(classifyReviewSize({ files: ["factory/workflows/x.ts"], changedLines: 1 }, rules)).toEqual({
      light: false,
      reason: "touches protected path factory/workflows/x.ts",
    });
  });

  test("a larger code change gets the full review", () => {
    expect(classifyReviewSize({ files: ["src/a.ts"], changedLines: 31 }, rules).light).toBe(false);
  });
});
