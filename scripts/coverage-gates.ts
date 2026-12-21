// The unit tests' coverage gates, read from the lcov report `bun test --coverage` writes (bunfig.toml [test]).
// `bun test` has one global threshold and measures only the files a test loads, so this script gates each folder as a
// whole and counts a gated file no test loads as wholly uncovered. Bun reports line and function coverage, not branches.
import fs from "node:fs";
import path from "node:path";

// The root tsconfig, which also checks this file, has no Bun types: the APIs used here.
declare const Bun: {
  Transpiler: new (options: { loader: "ts" }) => { transformSync(source: string): string };
  TOML: { parse(text: string): unknown };
  Glob: new (pattern: string) => { match(file: string): boolean; scanSync(cwd: string): Iterable<string> };
};

export type Gate = { glob: string; lines: number; functions: number };

export const COVERAGE_GATES: Gate[] = [
  { glob: "src/domain/**/*.ts", lines: 90, functions: 90 },
  { glob: "src/data/**/*.ts", lines: 80, functions: 80 },
];

/** Gated globs' files the gates never measure: the tests themselves, and the generated image map Metro needs. */
export const COVERAGE_EXCLUDE = ["**/*.test.ts", "src/data/exerciseImages.ts"];

export type FileCoverage = { file: string; lines: number; linesHit: number; functions: number; functionsHit: number };

export const parseLcov = (text: string): FileCoverage[] =>
  text
    .split("end_of_record")
    .map((record) => {
      const field = (key: string) => record.match(new RegExp(`^${key}:(.*)$`, "m"))?.[1];
      const count = (key: string) => Number(field(key) ?? 0);
      return { file: field("SF") ?? "", lines: count("LF"), linesHit: count("LH"), functions: count("FNF"), functionsHit: count("FNH") };
    })
    .filter((c) => c.file !== "");

const transpiler = new Bun.Transpiler({ loader: "ts" });

/** A file no test loaded, as wholly uncovered: one line per line of code left once types and comments are gone. */
export const unloaded = (file: string, source: string): FileCoverage => {
  const code = transpiler
    .transformSync(source)
    .split("\n")
    .filter((l) => l.trim() !== "" && !/^\s*(\/\/|\/\*|\*)/.test(l));
  return { file, lines: code.length, linesHit: 0, functions: 0, functionsHit: 0 };
};

const percent = (hit: number, total: number) => (total === 0 ? 100 : (100 * hit) / total);

/** One message per gate a folder misses; empty when every gate holds. */
export const gateFailures = (covered: FileCoverage[], gated: (glob: string) => string[], read: (file: string) => string): string[] => {
  const byFile = new Map(covered.map((c) => [c.file, c]));
  return COVERAGE_GATES.flatMap((gate) => {
    const files = gated(gate.glob).map((f) => byFile.get(f) ?? unloaded(f, read(f)));
    const sum = (key: keyof Omit<FileCoverage, "file">) => files.reduce((total, f) => total + f[key], 0);
    const lines = percent(sum("linesHit"), sum("lines"));
    const functions = percent(sum("functionsHit"), sum("functions"));
    const misses = [
      lines < gate.lines ? `${lines.toFixed(2)}% lines, below ${gate.lines}%` : "",
      functions < gate.functions ? `${functions.toFixed(2)}% functions, below ${gate.functions}%` : "",
    ].filter(Boolean);
    return misses.map((m) => `${gate.glob}: ${m}`);
  });
};

if (import.meta.main) {
  const root = path.resolve(__dirname, "..");
  const { test } = Bun.TOML.parse(fs.readFileSync(path.join(root, "bunfig.toml"), "utf8")) as { test: { coverageDir: string } };
  const report = path.join(root, test.coverageDir, "lcov.info");
  if (!fs.existsSync(report)) {
    console.error(`no coverage report at ${path.relative(root, report)}: run \`bun test --coverage\` first`);
    process.exit(1);
  }
  const excluded = (f: string) => COVERAGE_EXCLUDE.some((g) => new Bun.Glob(g).match(f));
  const gated = (glob: string) => [...new Bun.Glob(glob).scanSync(root)].filter((f) => !excluded(f)).sort();
  const failures = gateFailures(parseLcov(fs.readFileSync(report, "utf8")), gated, (f) => fs.readFileSync(path.join(root, f), "utf8"));
  for (const f of failures) console.error(`coverage gate failed: ${f}`);
  if (failures.length > 0) process.exit(1);
  console.log(`coverage gates hold: ${COVERAGE_GATES.map((g) => `${g.glob} ≥ ${g.lines}% lines, ${g.functions}% functions`).join("; ")}`);
}
