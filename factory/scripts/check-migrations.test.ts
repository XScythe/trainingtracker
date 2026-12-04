import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { schemaDifferences, schemaFromJournal } from "../../scripts/migration-schema";

const root = path.resolve(__dirname, "../..");
const cli = path.join(root, "scripts/check-migrations.ts");

const makeProject = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "migrations-cli-"));
  fs.symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"));
  fs.copyFileSync(path.join(root, "drizzle.config.ts"), path.join(dir, "drizzle.config.ts"));
  fs.copyFileSync(path.join(root, "package.json"), path.join(dir, "package.json"));
  fs.mkdirSync(path.join(dir, "src/data"), { recursive: true });
  fs.copyFileSync(path.join(root, "src/data/schema.ts"), path.join(dir, "src/data/schema.ts"));
  fs.cpSync(path.join(root, "drizzle"), path.join(dir, "drizzle"), { recursive: true });
  return dir;
};

const runCli = (dir: string) => spawnSync("bun", [cli], { cwd: dir, encoding: "utf8" });

const sqlFiles = (dir: string) => fs.readdirSync(path.join(dir, "drizzle")).filter((f) => f.endsWith(".sql"));

describe("schema from the migration journal", () => {
  test("applies every journal entry and sees the singleton constraint", () => {
    const schema = schemaFromJournal(path.join(root, "drizzle"));
    expect(schema.join("\n")).toContain("settings_singleton");
    expect(schemaDifferences(schema, schema)).toEqual([]);
  });

  test("a missing SQL file for a journal entry is an error", () => {
    const dir = makeProject();
    for (const f of sqlFiles(dir)) fs.rmSync(path.join(dir, "drizzle", f));
    expect(() => schemaFromJournal(path.join(dir, "drizzle"))).toThrow(/has no/);
  });

  test("differences are reported in both directions", () => {
    expect(schemaDifferences(["a", "b"], ["b", "c"])).toEqual(["missing from migrations: a", "unexpected in migrations: c"]);
  });
});

describe("schema semantics", () => {
  const withSql = (extra: string) => {
    const dir = makeProject();
    fs.writeFileSync(path.join(dir, "drizzle", "0001_extra.sql"), extra);
    const journalFile = path.join(dir, "drizzle/meta/_journal.json");
    const journal = JSON.parse(fs.readFileSync(journalFile, "utf8"));
    journal.entries.push({ idx: 1, version: "6", when: 1, tag: "0001_extra", breakpoints: true });
    fs.writeFileSync(journalFile, JSON.stringify(journal));
    return schemaFromJournal(path.join(dir, "drizzle"));
  };
  const base = schemaFromJournal(path.join(root, "drizzle"));

  test.each([
    [
      "inline UNIQUE",
      "CREATE TABLE t (a text); --> statement-breakpoint\nCREATE TABLE u (a text UNIQUE);",
      "CREATE TABLE t (a text); --> statement-breakpoint\nCREATE TABLE u (a text);",
    ],
    ["COLLATE NOCASE", "CREATE TABLE u (a text COLLATE NOCASE);", "CREATE TABLE u (a text);"],
    ["AUTOINCREMENT", "CREATE TABLE u (id integer PRIMARY KEY AUTOINCREMENT);", "CREATE TABLE u (id integer PRIMARY KEY);"],
    ["table-level UNIQUE", "CREATE TABLE u (a text, UNIQUE(a));", "CREATE TABLE u (a text);"],
  ])("detects %s", (_name, withSemantics, without) => {
    const a = withSql(withSemantics);
    const b = withSql(without);
    expect(schemaDifferences(b, a).length).toBeGreaterThan(0);
    expect(schemaDifferences(a, a)).toEqual([]);
  });

  test("detects semantics added to an existing column table", () => {
    expect(schemaDifferences(base, withSql("CREATE TABLE x (a text UNIQUE);"))).not.toEqual([]);
  });
});

describe("check:migrations CLI", () => {
  test("passes on the committed migrations", () => {
    const result = runCli(makeProject());
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("schema and migrations agree");
  }, 60_000);

  test("fails when the journaled SQL is deleted", () => {
    const dir = makeProject();
    for (const f of sqlFiles(dir)) fs.rmSync(path.join(dir, "drizzle", f));
    expect(runCli(dir).status).toBe(1);
  }, 60_000);

  test("fails when the journaled SQL is replaced by a comment", () => {
    const dir = makeProject();
    for (const f of sqlFiles(dir)) fs.writeFileSync(path.join(dir, "drizzle", f), "-- nothing\n");
    const result = runCli(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("does not produce the declared schema");
  }, 60_000);

  test("fails when the SQL drops the settings_singleton constraint", () => {
    const dir = makeProject();
    for (const f of sqlFiles(dir)) {
      const file = path.join(dir, "drizzle", f);
      fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/,\s*CONSTRAINT "settings_singleton"[^\n]*/, ""));
    }
    const result = runCli(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("settings_singleton");
  }, 60_000);
});
