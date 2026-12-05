import { describe, expect, test } from "bun:test";
import { parsePrFiles, type PrFile } from "./lib";
import { classifyReviewSize } from "./review-size";

const rules = { protectedPaths: ["factory/", ".github/", "package.json"], lightMaxChangedLines: 30 };
const changed = (...paths: string[]): PrFile[] => paths.map((path) => ({ path, status: "modified" }));
const pr = (files: PrFile[], changedLines: number) => ({ files, complete: true, changedFiles: files.length, changedLines });

describe("classifyReviewSize", () => {
  test("a small change outside protected paths is light", () => {
    expect(classifyReviewSize(pr(changed("src/domain/sets.ts"), 12), rules)).toEqual({
      light: true,
      docsOnly: false,
      reason: "12 changed lines",
    });
  });

  test("a docs-only change is docs-only at any size", () => {
    expect(classifyReviewSize(pr(changed("docs/research/x.md", "README.md"), 400), rules)).toEqual({
      light: true,
      docsOnly: true,
      reason: "docs only",
    });
  });

  test("Markdown under a protected path is not docs-only", () => {
    expect(classifyReviewSize(pr(changed("factory/agents/reviewer/agent.md"), 1), rules).docsOnly).toBe(false);
  });

  test("docs plus one code file is not docs-only", () => {
    expect(classifyReviewSize(pr(changed("docs/x.md", "src/a.ts"), 3), rules).docsOnly).toBe(false);
  });

  test("a one-line change to a protected path gets the full review", () => {
    expect(classifyReviewSize(pr(changed("factory/workflows/x.ts"), 1), rules)).toEqual({
      light: false,
      docsOnly: false,
      reason: "touches protected path factory/workflows/x.ts",
    });
  });

  test("a larger code change gets the full review", () => {
    expect(classifyReviewSize(pr(changed("src/a.ts"), 31), rules).light).toBe(false);
  });

  test("an empty file list is not docs-only", () => {
    expect(classifyReviewSize(pr([], 0), rules).docsOnly).toBe(false);
  });
});

describe("classifyReviewSize over renames, adds, deletes and truncation", () => {
  const rename = (from: string, to: string): PrFile => ({ path: to, previousPath: from, status: "renamed" });
  const cases: [string, PrFile[], { docsOnly: boolean; light: boolean; reason: RegExp }][] = [
    [
      "a protected reviewer brief moved into docs/",
      [rename("factory/agents/reviewer/agent.md", "docs/reviewer.md")],
      { docsOnly: false, light: false, reason: /protected path factory\/agents\/reviewer\/agent\.md/ },
    ],
    [
      "a CI workflow moved into docs/",
      [rename(".github/workflows/check.yml", "docs/check.yml")],
      { docsOnly: false, light: false, reason: /protected path \.github/ },
    ],
    [
      "package.json renamed to a Markdown file",
      [rename("package.json", "package.md")],
      { docsOnly: false, light: false, reason: /protected path package\.json/ },
    ],
    ["code renamed into docs/", [rename("src/a.ts", "docs/a.ts")], { docsOnly: false, light: true, reason: /changed lines/ }],
    ["code renamed to Markdown", [rename("src/domain/a.ts", "src/domain/a.md")], { docsOnly: false, light: true, reason: /changed lines/ }],
    ["docs renamed out of docs/ into code", [rename("docs/a.md", "src/a.ts")], { docsOnly: false, light: true, reason: /changed lines/ }],
    ["docs renamed within docs/", [rename("docs/a.md", "docs/b.md")], { docsOnly: true, light: true, reason: /docs only/ }],
    [
      "a protected file deleted beside a docs edit",
      [{ path: "factory/scripts/x.ts", status: "removed" }, ...changed("docs/a.md")],
      { docsOnly: false, light: false, reason: /protected path factory\/scripts\/x\.ts/ },
    ],
    [
      "a code file deleted beside a docs add",
      [
        { path: "src/a.ts", status: "removed" },
        { path: "docs/a.md", status: "added" },
      ],
      { docsOnly: false, light: true, reason: /changed lines/ },
    ],
    [
      "a docs file added and one deleted",
      [
        { path: "docs/a.md", status: "removed" },
        { path: "docs/b.md", status: "added" },
      ],
      { docsOnly: true, light: true, reason: /docs only/ },
    ],
  ];
  for (const [name, files, want] of cases) {
    test(name, () => {
      const got = classifyReviewSize(pr(files, 5), rules);
      expect({ docsOnly: got.docsOnly, light: got.light }).toEqual({ docsOnly: want.docsOnly, light: want.light });
      expect(got.reason).toMatch(want.reason);
    });
  }

  test("a truncated list is neither docs-only nor light, even when every listed file is docs", () => {
    const got = classifyReviewSize({ files: changed("docs/a.md"), complete: false, changedFiles: 101, changedLines: 2 }, rules);
    expect(got).toEqual({ light: false, docsOnly: false, reason: "file list incomplete (1 of 101 files)" });
  });
});

describe("parsePrFiles", () => {
  const page = (n: number, offset = 0) => Array.from({ length: n }, (_, i) => ({ filename: `docs/${offset + i}.md`, status: "modified" }));

  test("keeps both endpoints of a rename", () => {
    const list = parsePrFiles([[{ filename: "docs/r.md", previous_filename: "factory/agents/reviewer/agent.md", status: "renamed" }]], 1);
    expect(list).toEqual({
      files: [{ path: "docs/r.md", previousPath: "factory/agents/reviewer/agent.md", status: "renamed" }],
      complete: true,
      changedFiles: 1,
    });
  });

  test("joins every page: 250 files over three pages is complete", () => {
    const list = parsePrFiles([page(100), page(100, 100), page(50, 200)], 250);
    expect(list.files).toHaveLength(250);
    expect(list.complete).toBe(true);
  });

  test("a list shorter than the PR's changed_files (the API's 3000-file cap, a lost page) is incomplete", () => {
    expect(parsePrFiles([page(100)], 101).complete).toBe(false);
    expect(parsePrFiles([page(100), page(100, 100)], 3500).complete).toBe(false);
  });
});
