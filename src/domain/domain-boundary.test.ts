import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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
  const r = spawnSync("bun", ["lint", "--no-script", "-c", ".oxlintrc.json", "--no-ignore", "--format", "json", ...fixtures], {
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
    const originals = fixtures.map((f) => readFileSync(f, "utf8"));
    const controlDir = mkdtempSync(path.join(tmpdir(), "boundary-fmt-control-"));
    const control = path.join(controlDir, "control.ts");
    // Dirty every fixture so a fixture that escapes lint or format discovery is observable.
    for (const f of fixtures) writeFileSync(f, "debugger;\nexport   const   dirty=1\n");
    writeFileSync(control, "export   const   dirty=1\n");
    try {
      // Every generated path, control included, must be invisible to ordinary repository discovery.
      expect(path.relative(root, control).startsWith("..")).toBe(true);
      const git = spawnSync("git", ["ls-files", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
      expect(git.status).toBe(0);
      for (const f of [...fixtures, fixtureDir]) expect(git.stdout).not.toContain(rel(f));
      expect(git.stdout).not.toContain(".boundary-fixture-");
      const listed = run(["lint", "--no-script", "--type-aware", "--list-files", "src/domain"]);
      expect(listed.status).toBe(0);
      const listedFiles = (listed.stdout + listed.stderr).split("\n").map((l) => (l.trim() ? rel(l.trim()) : ""));
      expect(listedFiles).toContain("src/domain/domain-boundary.test.ts");
      for (const f of fixtures) expect(listedFiles).not.toContain(rel(f));

      const lint = run(["lint", "--no-script", "--type-aware", "--format", "json", "src/domain"]);
      const lintDiagnostics = (JSON.parse(lint.stdout) as { diagnostics: Diagnostic[] }).diagnostics;
      expect(lintDiagnostics.filter((d) => d.filename.includes(".boundary-fixture-"))).toEqual([]);

      const fmt = run(["fmt", "--no-script", "--check", ...fixtures.map(rel), rel(control)]);
      expect(fmt.status).toBe(1);
      expect(fmt.stdout + fmt.stderr).toContain("1 file needs formatting");
      expect(fmt.stdout + fmt.stderr).not.toMatch(/\.boundary-fixture-/);
    } finally {
      rmSync(controlDir, { recursive: true, force: true });
      for (const [i, f] of fixtures.entries()) writeFileSync(f, originals[i]);
    }
    const tsc = run(["run", "tsrs", "--listFilesOnly", "-p", "tsconfig.json"]);
    expect(tsc.status).toBe(0);
    expect(tsc.stdout).not.toContain(".boundary-fixture-");
  }, 120_000);

  beforeAll(() => {
    lintAll();
  }, 60_000);

  it.each(cases)("$name", ({ file, count }) => {
    expect(errorsFor(file)).toHaveLength(count);
  });
});
