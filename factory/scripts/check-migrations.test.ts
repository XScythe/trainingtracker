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
