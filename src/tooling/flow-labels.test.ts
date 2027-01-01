// test-inputs: .maestro app src modules assets scripts
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fragmentsOf, kotlinFragmentsOf, selectorsOf, typedIn, unknownLabels } from "../../scripts/flow-labels";
import { sourceFiles } from "../../scripts/source-files";

const root = path.join(__dirname, "..", "..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const filesIn = (dir: string, end: RegExp) =>
  fs
    .readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((file) => end.test(file))
    .map((file) => `${dir}/${file}`);

/** What Android shows, not the app: its file picker with the file to import, and its keyboard. */
const OUTSIDE = [
  "Show roots",
  "Downloads",
  "synthetic-lyfta-export.xlsx",
  "synthetic-lyfta-last-week.xlsx",
  "com.google.android.inputmethod.latin:id/keyboard_holder",
];

describe("a Maestro flow", () => {
  const flows = filesIn(".maestro", /\.yaml$/).map((file) => [file, Bun.YAML.parse(read(file))] as const);
  const fragments = [
    ...sourceFiles(root, ["app", "src"])
      .filter((file) => !/\.test\.tsx?$|^src\/data\/testing\.ts$/.test(file))
      .flatMap((file) => fragmentsOf(file, read(file))),
    ...filesIn("modules", /\/main\/.*\.kt$/).flatMap((file) => kotlinFragmentsOf(read(file))),
  ];
  const library = JSON.parse(read("assets/free-exercise-db/exercises.json")) as { name: string }[];
  const names = [...library.map(({ name }) => name), ...flows.flatMap(([, flow]) => typedIn(flow)), ...OUTSIDE];

  it("is read with what it looks for", () => {
    expect(selectorsOf(flows)).toContain("Finish Session");
  });

  it.each(flows)("%s looks only for what the app can say", (_, flow) => {
    expect(unknownLabels(selectorsOf(flow), fragments, names)).toEqual([]);
  });
});

describe("a label in a flow", () => {
  const source = `
    import { x } from "./Imported words";
    const place = (n: number, of: number) => \`Warm-up \${n} of \${of}\`;
    export const A = () => <Row className="hidden words" testID="next-up" label={\`Edit \${name}\`}>Which units do you use?</Row>;
  `;
  const unknown = (...selectors: string[]) => unknownLabels(selectors, fragmentsOf("a.tsx", source), ["Barbell Squat"]);

  it.each([
    ["a whole text", "Which units do you use\\?"],
    ["a template around a name", "Edit Barbell Squat"],
    ["a template around numbers", "Warm-up 1 of 4"],
    ["another case", "warm-up 1 OF 4"],
    ["a wildcard that cuts a text short", "Which units.*"],
    ["a wildcard before the end of a text", ".*you use\\?"],
    ["an id", "next-up"],
    ["either of two", "Which units do you use\\?|Edit Barbell Squat"],
  ])("passes: %s", (_, selector) => {
    expect(unknown(selector)).toEqual([]);
  });

  it.each([
    ["a word nothing says", "Remove Barbell Squat"],
    ["a name nothing gives", "Edit Leg Press"],
    ["a part of a word", "Edit Barbell Squatting"],
    ["one of two", "Which units do you use\\?|Which language\\?"],
    ["words of an import or a class", "Imported words|hidden words"],
  ])("fails: %s", (_, selector) => {
    expect(unknown(selector)).toEqual([selector]);
  });

  it("is read at any depth of a flow, but not where it must be gone", () => {
    const flow = [
      { tapOn: "a" },
      { retry: { commands: [{ tapOn: { id: "b" } }, { extendedWaitUntil: { visible: "c", timeout: 1 } }] } },
      { assertNotVisible: "d" },
      { inputText: "e" },
    ];
    expect(selectorsOf(flow)).toEqual(["a", "b", "c"]);
    expect(typedIn(flow)).toEqual(["e"]);
  });

  it("may be the notification's, which Kotlin writes", () => {
    expect(kotlinFragmentsOf('val a = "Tap to finish"; val b = "Set $n of ${left + 1} left"')).toEqual([
      "Tap to finish",
      "Set",
      "of",
      "left",
    ]);
  });
});
