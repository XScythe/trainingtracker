import { describe, expect, test } from "bun:test";
import type { PrFile } from "./lib";
import { type GateRules, gateByRating, gateByRules, gateComment, type Rating } from "./review-gate";

const rules: GateRules = {
  dangerPaths: ["drizzle/", "src/data/backup.ts"],
  solUpToLines: 200,
  astraAboveLines: 1000,
  astraAtComplexity: 2,
};
const file = (path: string, lines: number): PrFile => ({ path, status: "modified", lines });
const gate = (files: PrFile[], over: Partial<Parameters<typeof gateByRules>[0]> = {}) =>
  gateByRules({ labels: [], ticketLabels: [], list: { files, complete: true, changedFiles: files.length }, ...over }, rules);

describe("gateByRules", () => {
  test.each([
    [200, "sol"],
    [201, "rate"],
    [1000, "rate"],
    [1001, "astra"],
  ] as const)("%i lines of product code: %s", (lines, choice) => {
    expect(gate([file("src/components/Rest.tsx", lines)]).choice).toBe(choice);
  });

  test("tests, docs and generated files do not count towards the size", () => {
    const files = ["src/domain/sets.test.ts", "tests/train.test.tsx", ".maestro/session.yaml", "docs/a.md", "bun.lock", "src/data/x.json"];
    expect(gate([file("src/domain/sets.ts", 20), ...files.map((path) => file(path, 5000))])).toMatchObject({ choice: "sol", by: "size" });
  });

  test("one changed line of a dangerous file gets Astra", () => {
    expect(gate([file("src/data/backup.ts", 1)])).toMatchObject({ choice: "astra", by: "danger" });
  });

  test("a dangerous file that was moved away gets Astra", () => {
    const moved: PrFile = { path: "src/data/copy.ts", previousPath: "src/data/backup.ts", status: "renamed", lines: 0 };
    expect(gate([moved]).choice).toBe("astra");
  });

  test("the test of a dangerous file is not dangerous", () => {
    expect(gate([file("src/data/backup.test.ts", 40)]).choice).toBe("sol");
  });

  test("a file list GitHub cut short gets Astra", () => {
    const files = [file("src/a.ts", 1)];
    const list = { files, complete: false, changedFiles: 4000 };
    expect(gate(files, { list })).toMatchObject({ choice: "astra", by: "incomplete" });
  });

  test("a label decides before danger and size, and the PR's before its ticket's", () => {
    const danger = [file("src/data/backup.ts", 5000)];
    expect(gate(danger, { labels: ["review:sol"] })).toMatchObject({ choice: "sol", by: "label" });
    expect(gate([file("src/a.ts", 1)], { ticketLabels: ["bug", "review:astra"] })).toMatchObject({ choice: "astra", by: "label" });
    expect(gate(danger, { labels: ["review:sol"], ticketLabels: ["review:astra"] }).choice).toBe("sol");
  });
});

describe("gateByRating", () => {
  const plain: Rating = {
    impact: "medium",
    rollback: "medium",
    timing: false,
    restart: false,
    agreement: false,
    calculations: false,
    reason: "Only the picker.",
  };
  test.each<[string, Partial<Rating>, "astra" | "sol"]>([
    ["nothing stands out", {}, "sol"],
    ["one kind of complexity", { timing: true }, "sol"],
    ["two kinds of complexity", { timing: true, restart: true }, "astra"],
    ["large impact", { impact: "large" }, "astra"],
    ["high rollback cost", { rollback: "high" }, "astra"],
  ])("%s", (_name, over, choice) => {
    expect(gateByRating({ ...plain, ...over }, rules).choice).toBe(choice);
  });

  test("no rating gets Astra", () => {
    expect(gateByRating(null, rules).choice).toBe("astra");
  });
});

test("the comment names the model and why, and does not count as a review round", () => {
  const comment = gateComment({ choice: "astra", by: "danger", reason: "touches stored data (src/data/backup.ts)" });
  expect(comment).toContain("**Astra**: touches stored data (src/data/backup.ts)");
  expect(comment).not.toStartWith("<!-- factory:review");
});
