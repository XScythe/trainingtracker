import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { factoryDir } from "./lib";
import { loadWorkflowFile, registrationProblems } from "./workflow-load";

const files = readdirSync(join(factoryDir, "workflows"))
  .filter((name) => name.endsWith(".ts"))
  .map((name) => join(factoryDir, "workflows", name));

describe("factory workflow files", () => {
  for (const file of files) {
    test(`${file} loads and registers each workflow once, triggers on the newest version`, async () => {
      const registered = await loadWorkflowFile(file);
      expect(registered.length).toBeGreaterThan(0);
      expect(registrationProblems(registered)).toEqual([]);
    });
  }
});

describe("registrationProblems", () => {
  test("flags triggers left on an older version", () => {
    const problems = registrationProblems([
      { name: "tt-review", version: 1, triggers: 1 },
      { name: "tt-review", version: 2, triggers: 1 },
    ]);
    expect(problems).toEqual(["tt-review@1 has triggers but tt-review@2 is newer; only the newest version should start runs"]);
  });

  test("flags a version registered twice", () => {
    expect(
      registrationProblems([
        { name: "a", version: 1, triggers: 0 },
        { name: "a", version: 1, triggers: 0 },
      ]),
    ).toEqual(["a registers a version twice: 1, 1"]);
  });
});
