import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = path.join(__dirname, "..", "..");
const fixtureDir = mkdtempSync(path.join(__dirname, ".boundary-fixture-"));
afterAll(() => rmSync(fixtureDir, { recursive: true, force: true }));

type Diagnostic = { code: string; filename: string; severity: string };

let counter = 0;
const fixtures: string[] = [];
const fixture = (code: string, ext = "ts") => {
  const file = path.join(fixtureDir, `f${counter++}.${ext}`);
  writeFileSync(file, code);
  fixtures.push(file);
  return file;
};

let diagnostics: Diagnostic[] | undefined;
const lintAll = () => {
  if (diagnostics) return diagnostics;
  const r = spawnSync("bun", ["run", "oxlint", "-c", ".oxlintrc.json", "--no-ignore", "--format", "json", ...fixtures], {
    cwd: root,
    encoding: "utf8",
  });
  diagnostics = (JSON.parse(r.stdout) as { diagnostics: Diagnostic[] }).diagnostics;
  return diagnostics;
};
const errorsFor = (file: string) =>
  lintAll().filter((d) => path.resolve(root, d.filename) === file && d.code === "eslint(no-restricted-imports)");

const staticImport = (mod: string) => `import x from "${mod}";\nexport const y = x;\n`;
const dynamicImport = (mod: string) => `export const y = () => import("${mod}");\n`;

const forbidden = [
  "react",
  "react-native",
  "expo-router",
  "expo-sqlite",
  "drizzle-orm",
  "drizzle-orm/expo-sqlite",
  "../data/client",
  "../db",
  "bun:sqlite",
  "bun:test",
  "better-sqlite3",
  "sqlite3",
  "node:sqlite",
  "@libsql/client",
  "pg",
];
const dynamicForbidden = ["react", "expo-sqlite", "../data/client", "../db", "node:sqlite", "bun:sqlite", "better-sqlite3"];

const cases = [
  ...forbidden.map((mod) => ({ name: `fails when importing ${mod}`, file: fixture(staticImport(mod)), count: 1 })),
  ...dynamicForbidden.map((mod) => ({ name: `fails on dynamic import of ${mod}`, file: fixture(dynamicImport(mod)), count: 1 })),
  { name: "fails on static react import in .mts files", file: fixture(staticImport("react"), "mts"), count: 1 },
  { name: "allows pure imports", file: fixture(`import { a } from "./other";\nexport const y = a;\n`), count: 0 },
];

describe("domain layer import boundary", () => {
  it("keeps every generated fixture out of ordinary check discovery", () => {
    const rel = (f: string) => path.relative(root, f);
    const run = (args: string[]) => spawnSync("bun", args, { cwd: root, encoding: "utf8" });
    const lint = run(["run", "oxlint", "--type-aware", "--format", "json", "src/domain"]);
    const seen = (JSON.parse(lint.stdout) as { diagnostics: Diagnostic[] }).diagnostics.filter((d) =>
      d.filename.includes(".boundary-fixture-"),
    );
    expect(seen).toEqual([]);
    const fmt = run(["fmt", "--no-script", "--check", ...fixtures.map(rel)]);
    expect(fmt.stdout + fmt.stderr).not.toMatch(/\.boundary-fixture-/);
    const tsc = run(["check", "--no-script", "--listFilesOnly"]);
    expect(tsc.stdout).not.toContain(".boundary-fixture-");
  }, 120_000);

  beforeAll(() => {
    lintAll();
  }, 60_000);

  it.each(cases)("$name", ({ file, count }) => {
    expect(errorsFor(file)).toHaveLength(count);
  });
});
