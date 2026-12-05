import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { fullChecks } from "../../scripts/check";

const root = path.resolve(__dirname, "../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

/** The `## Owned by tooling` section of CODING_STANDARDS.md, up to the next `## ` heading. */
const ownedSection = (): string => {
  const text = read("CODING_STANDARDS.md");
  const match = text.match(/^## Owned by tooling\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
  if (!match?.[1]) throw new Error("CODING_STANDARDS.md has no `## Owned by tooling` section");
  return match[1];
};

/** The check names in the first column of the section's table, e.g. "| `lint` | Oxlint | ... |" gives "lint". */
const tableChecks = (section: string): string[] =>
  section
    .split("\n")
    .map((line) => line.match(/^\|\s*`([^`]+)`\s*\|/)?.[1])
    .filter((name): name is string => name !== undefined);

describe("CODING_STANDARDS.md Owned by tooling", () => {
  test("lists exactly the checks `bun run check` runs, once each", () => {
    const listed = tableChecks(ownedSection());
    expect(listed.toSorted()).toEqual(fullChecks.map((c) => c.name).toSorted());
    expect(new Set(listed).size).toBe(listed.length);
  });

  test("each row names its tool and the rules it owns", () => {
    for (const line of ownedSection()
      .split("\n")
      .filter((l) => /^\|\s*`/.test(l))) {
      const cells = line
        .split("|")
        .slice(1, -1)
        .map((c) => c.trim());
      expect(cells).toHaveLength(3);
      expect(cells.every((c) => c.length > 0)).toBe(true);
    }
  });
});

describe("agent briefs", () => {
  test("the reviewer never reports what tooling owns", () => {
    expect(read("factory/agents/reviewer/agent.md")).toMatch(/Owned by tooling/);
  });

  test.each(["implementer", "rework", "rework-human", "rework-light"])(
    "the %s brief runs check:quick while working and check before pushing",
    (agent) => {
      const brief = read(`factory/agents/${agent}/agent.md`);
      expect(brief).toContain("`bun run check:quick`");
      expect(brief).toContain("`bun run check`");
    },
  );
});
