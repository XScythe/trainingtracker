import { describe, expect, test } from "bun:test";
import { classifyReviewSize } from "./review-size";

const rules = { protectedPaths: ["factory/", ".github/", "package.json"], lightMaxChangedLines: 30 };

describe("classifyReviewSize", () => {
  test("a small change outside protected paths is light", () => {
    expect(classifyReviewSize({ files: ["src/domain/sets.ts"], changedLines: 12 }, rules)).toEqual({
      light: true,
      docsOnly: false,
      reason: "12 changed lines",
    });
  });

  test("a docs-only change is docs-only at any size", () => {
    expect(classifyReviewSize({ files: ["docs/research/x.md", "README.md"], changedLines: 400 }, rules)).toEqual({
      light: true,
      docsOnly: true,
      reason: "docs only",
    });
  });

  test("Markdown under a protected path is not docs-only", () => {
    expect(classifyReviewSize({ files: ["factory/agents/reviewer/agent.md"], changedLines: 1 }, rules).docsOnly).toBe(false);
  });

  test("docs plus one code file is not docs-only", () => {
    expect(classifyReviewSize({ files: ["docs/x.md", "src/a.ts"], changedLines: 3 }, rules).docsOnly).toBe(false);
  });

  test("a one-line change to a protected path gets the full review", () => {
    expect(classifyReviewSize({ files: ["factory/workflows/x.ts"], changedLines: 1 }, rules)).toEqual({
      light: false,
      docsOnly: false,
      reason: "touches protected path factory/workflows/x.ts",
    });
  });

  test("a larger code change gets the full review", () => {
    expect(classifyReviewSize({ files: ["src/a.ts"], changedLines: 31 }, rules).light).toBe(false);
  });
});
