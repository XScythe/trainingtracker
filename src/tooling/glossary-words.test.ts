import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkEnv } from "../../scripts/check";
import { avoidedNames, glossaryWords } from "../../scripts/glossary-words";

const root = path.resolve(__dirname, "../..");
const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const GLOSSARY = `# Glossary

**Workout Template**:
One planned training day.
_Avoid_: Workout, routine, day

**Superset**:
Exercise Slots back to back.
_Avoid_: Circuit, giant set

**Estimated 1RM**:
The predicted maximum load for one rep.
_Avoid_: Max, e1RM
`;

/** The names in `source` the guard refuses under `markdown`, with the phrase each holds. */
const refused = (source: string, markdown = GLOSSARY) =>
  avoidedNames("a.ts", source, glossaryWords(markdown)).map(({ name, phrase }) => `${name}: ${phrase}`);

describe("the glossary words guard", () => {
  it("fails on a declared name holding an avoided word, naming the file, line, name and word", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "glossary-words-"));
    scratch.push(dir);
    fs.writeFileSync(path.join(dir, "GLOSSARY.md"), GLOSSARY);
    fs.mkdirSync(path.join(dir, "src/domain"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src/domain/a.ts"), "export const a = 1;\nexport const workoutId = 2;\n");
    const r = spawnSync("bun", [path.join(root, "scripts/glossary-words.ts")], {
      cwd: dir,
      encoding: "utf8",
      env: checkEnv() as NodeJS.ProcessEnv,
    });
    expect(r.status).toBe(1);
    expect(`${r.stdout}${r.stderr}`).toContain('✗ src/domain/a.ts:2 `workoutId` says "Workout"');
  });

  it("refuses avoided words and phrases in every kind of declaration", () => {
    const source = `
      const routineName = 1;
      function circuitOf(giantSets: number[]) {}
      interface WorkoutSummary { e1RM: number }
      type Days = { routine: string };
      class Circuit { workout() {} }
      const { a: dayCount } = { a: 1 };`;
    expect(refused(source)).toEqual([
      "routineName: routine",
      "circuitOf: Circuit",
      "giantSets: giant set",
      "WorkoutSummary: Workout",
      "e1RM: e1RM",
      "routine: routine",
      "Circuit: Circuit",
      "workout: Workout",
    ]);
  });

  it("passes an avoided word inside a glossary term", () => {
    expect(refused("const workoutTemplateId = 1; const estimated1RM = 2; type WorkoutTemplateDay = 3;")).toEqual([]);
  });

  it("leaves ordinary words to review, and names the code only uses", () => {
    expect(refused("const maxKg = 1; const days = []; const target = Math.max(1, 2); routine.workout(circuit);")).toEqual([]);
  });

  it("lets a name through with a glossary-ok comment on its line or the one above", () => {
    const source = "// glossary-ok: Lyfta's column\nconst workout = 1;\nconst routine = 2; // glossary-ok: Lyfta's column";
    expect(refused(source)).toEqual([]);
  });

  it("reads every term and avoided phrase of the real glossary", () => {
    const glossary = glossaryWords(fs.readFileSync(path.join(root, "GLOSSARY.md"), "utf8"));
    expect(glossary.terms.length).toBeGreaterThan(30);
    expect(glossary.avoided.map((a) => a.phrase)).toEqual(expect.arrayContaining(["Workout", "RPE", "giant set", "Substitute"]));
  });
});
