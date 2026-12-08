import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkEnv } from "../../scripts/check";
import { avoidedNames, glossaryWords, ORDINARY } from "../../scripts/glossary-words";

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
const real = glossaryWords(fs.readFileSync(path.join(root, "GLOSSARY.md"), "utf8"));

/** The names in `source` the guard refuses under `glossary`, with the phrase each holds. */
const refused = (source: string, glossary = glossaryWords(GLOSSARY)) =>
  avoidedNames("a.tsx", source, glossary).map(({ name, phrase }) => `${name}: ${phrase}`);

/** Runs the guard's command in a scratch checkout holding `files` and the small glossary above. */
const guard = (files: Record<string, string>, setup?: (dir: string) => void) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "glossary-words-"));
  scratch.push(dir);
  for (const [file, text] of Object.entries({ "GLOSSARY.md": GLOSSARY, ...files })) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  setup?.(dir);
  const r = spawnSync("bun", [path.join(root, "scripts/glossary-words.ts")], {
    cwd: dir,
    encoding: "utf8",
    env: checkEnv() as NodeJS.ProcessEnv,
  });
  return { status: r.status, output: `${r.stdout}${r.stderr}` };
};

describe("the glossary words guard", () => {
  it("fails on a declared name holding an avoided word, naming the file, line, name and word", () => {
    const { status, output } = guard({ "src/domain/a.ts": "export const a = 1;\nexport const workoutId = 2;\n" });
    expect(status).toBe(1);
    expect(output).toContain('✗ src/domain/a.ts:2 `workoutId` says "Workout"');
  });

  it("in a Git checkout, reads tracked and new files but not ignored ones", () => {
    const { status, output } = guard(
      {
        ".gitignore": ".boundary-fixture-*/\n",
        "src/domain/.boundary-fixture-1/a.ts": "export const workoutId = 1;\n",
        "src/domain/tracked.ts": "export const routineId = 1;\n",
        "tests/new.ts": "export const circuitId = 1;\n",
      },
      (dir) => {
        const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, env: checkEnv() as NodeJS.ProcessEnv });
        git("init", "-q");
        git("add", "src/domain/tracked.ts");
      },
    );
    expect(status).toBe(1);
    expect(output).toContain("src/domain/tracked.ts:1 `routineId`");
    expect(output).toContain("tests/new.ts:1 `circuitId`");
    expect(output).not.toContain("boundary-fixture");
  });

  // Each declaration form the guard checks, holding `workout`, with a control that only holds a glossary term.
  const FORMS: [string, string][] = [
    ["variable", "const workoutX = 1;"],
    ["destructured local", "const { a: workoutX } = o; const [workoutY] = xs;"],
    ["function", "function workoutX() {}"],
    ["named function expression", "const f = function workoutX() {};"],
    ["parameter", "const f = (workoutX: number) => workoutX;"],
    ["type parameter", "type F<WorkoutX> = WorkoutX;"],
    ["class", "class WorkoutX {}"],
    ["named class expression", "const C = class WorkoutX {};"],
    ["interface", "interface WorkoutX {}"],
    ["type alias", "type WorkoutX = number;"],
    ["enum and member", "enum E { WorkoutX }"],
    ["namespace", "namespace WorkoutX {}"],
    [
      "class property, method, getter and setter",
      "class C { workoutX = 1; workoutY() {} get workoutZ() { return 1; } set workoutZ(v) {} }",
    ],
    ["private field and method", "class C { #workoutX = 1; #workoutY() {} get #workoutZ() { return 1; } }"],
    ["interface members", "interface I { workoutX: number; workoutY(): void; get workoutZ(): number; set workoutZ(v: number); }"],
    ["type literal member", "type T = { workoutX: number };"],
    ["object property, method, getter and shorthand", "const o = { workoutX: 1, workoutY() {}, get workoutZ() { return 1; }, workoutW };"],
  ];

  it.each(FORMS)("checks a %s", (_, source) => {
    expect(refused(source).length).toBeGreaterThan(0);
    expect(refused(source.replaceAll("workout", "workoutTemplate").replaceAll("Workout", "WorkoutTemplate"))).toEqual([]);
  });

  it("leaves quoted and computed member names, which are usually another system's, and names only used", () => {
    expect(refused('const o = { "Workout Name": 1, ["routine"]: 2 }; enum E { "Workout" = 1 } routine.workout(circuit);')).toEqual([]);
  });

  it("refuses avoided phrases and passes an avoided word inside a glossary term", () => {
    expect(refused("function circuitOf(giantSets: number[]) {}")).toEqual(["circuitOf: Circuit", "giantSets: giant set"]);
    expect(refused("const workoutTemplateId = 1; const estimated1RM = 2; type WorkoutTemplateDay = 3;")).toEqual([]);
  });

  /** The plural of a camelCase or snake_case word: entry → entries, match → matches, PB → PBs. */
  const plural = (w: string) => (/[^aeiou]y$/i.test(w) ? `${w.slice(0, -1)}ies` : /(s|x|ch|sh)$/i.test(w) ? `${w}es` : `${w}s`);
  const forms = (phrase: string) => {
    const parts = phrase.replaceAll("'", "").split(/\s+/);
    const camel = parts.map((p) => (p === p.toUpperCase() ? p : p[0].toUpperCase() + p.slice(1).toLowerCase()));
    const snake = parts.map((p) => p.toLowerCase());
    return [
      `my${camel.join("")}`,
      `my${[...camel.slice(0, -1), plural(camel.at(-1) ?? "")].join("")}`,
      `my_${snake.join("_")}`,
      `my_${[...snake.slice(0, -1), plural(snake.at(-1) ?? "")].join("_")}`,
    ];
  };

  it("refuses every avoided phrase of the real glossary, singular and plural, camelCase and snake_case", () => {
    const missed = real.avoided.flatMap(({ phrase }) => forms(phrase).filter((name) => refused(`const ${name} = 1;`, real).length === 0));
    expect(missed).toEqual([]);
    expect(real.avoided.map((a) => a.phrase)).toEqual(expect.arrayContaining(["Workout", "RPE", "PB", "giant set", "Exercise entry"]));
  });

  it("leaves every ordinary word to review, singular and plural, camelCase and snake_case", () => {
    expect(ORDINARY.size).toBeGreaterThan(25);
    const flagged = [...ORDINARY].flatMap((word) => forms(word).filter((name) => refused(`const ${name} = 1;`, real).length > 0));
    expect(flagged).toEqual([]);
  });

  it("lets a name through only with a real glossary-ok line comment on its line or the one above", () => {
    expect(refused("// glossary-ok: Lyfta's column\nconst workout = 1;\nconst routine = 2; // glossary-ok: Lyfta's column")).toEqual([]);
    const lookalikes = [
      'const workout = "// glossary-ok: in a string";',
      "const workout = `// glossary-ok: in a template ${1}`;",
      'const s = "// glossary-ok: a string above";\nconst workout = 1;',
      "/* // glossary-ok: in a block comment */ const workout = 1;",
      "// glossary-ok:\nconst workout = 1;",
    ];
    expect(lookalikes.map((source) => refused(source))).toEqual(lookalikes.map(() => ["workout: Workout"]));
  });
});
