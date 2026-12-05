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

const runCli = (dir: string, tmp?: string) =>
  spawnSync("bun", [cli], { cwd: dir, encoding: "utf8", env: tmp ? { ...process.env, TMPDIR: tmp } : process.env });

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

describe("runtime migration mapping", () => {
  const editMapping = (edit: (source: string) => string) => {
    const dir = makeProject();
    const file = path.join(dir, "drizzle/migrations.js");
    fs.writeFileSync(file, edit(fs.readFileSync(file, "utf8")));
    return dir;
  };
  const journalTags = (): string[] =>
    JSON.parse(fs.readFileSync(path.join(root, "drizzle/meta/_journal.json"), "utf8")).entries.map((e: { tag: string }) => e.tag);

  test("the committed mapping covers every journal entry", () => {
    expect(journalTags().length).toBeGreaterThan(1);
    expect(() => schemaFromJournal(path.join(root, "drizzle"))).not.toThrow();
  });

  test.each(journalTags().map((tag, index) => [tag, index] as const))(
    "removing the mapping for %s is an error",
    (tag, index) => {
      const key = `m${String(index).padStart(4, "0")}`;
      const dir = editMapping((source) =>
        source
          .replace(new RegExp(`import ${key} from '[^']*';\\n`), "")
          .replace(new RegExp(`\\n?\\s*${key},?`), "")
          .replace(/,(\s*\})/, "$1"),
      );
      expect(() => schemaFromJournal(path.join(dir, "drizzle"))).toThrow(new RegExp(`${key}|${tag}`));
      expect(runCli(dir).status).toBe(1);
    },
    60_000,
  );

  test("a mapping that points at the wrong SQL file is an error", () => {
    const [first, second] = journalTags();
    const dir = editMapping((source) =>
      source.replace(`./${first}.sql`, "@@").replace(`./${second}.sql`, `./${first}.sql`).replace("@@", `./${second}.sql`),
    );
    expect(() => schemaFromJournal(path.join(dir, "drizzle"))).toThrow(/maps m000/);
  });

  test.each([0, 1])("changing the idx of journal entry %i is an error", (position) => {
    const dir = makeProject();
    const file = path.join(dir, "drizzle/meta/_journal.json");
    const journal = JSON.parse(fs.readFileSync(file, "utf8"));
    journal.entries[position].idx = 7;
    fs.writeFileSync(file, JSON.stringify(journal));
    expect(() => schemaFromJournal(path.join(dir, "drizzle"))).toThrow(/m0007|idx/);
  });

  test("a mapping for a migration that is not journaled is an error", () => {
    const dir = editMapping((source) => source.replace(/(\s*)\}\s*\}\s*$/, ",\n m0099$1}\n}"));
    expect(() => schemaFromJournal(path.join(dir, "drizzle"))).toThrow(/m0099/);
  });
});

describe("scratch trees", () => {
  test("a failed check leaves no generated files in the project or the temp directory", () => {
    const dir = makeProject();
    const before = fs.readdirSync(dir).sort();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "migrations-cli-tmp-"));
    for (const f of sqlFiles(dir)) fs.writeFileSync(path.join(dir, "drizzle", f), "-- nothing\n");
    expect(runCli(dir, tmp).status).toBe(1);
    expect(fs.readdirSync(dir).sort()).toEqual(before);
    expect(fs.readdirSync(tmp).filter((name) => name.startsWith("drizzle-check-"))).toEqual([]);
  }, 60_000);

  test("scratch trees are created outside the project", () => {
    const source = fs.readFileSync(cli, "utf8");
    expect(source).not.toContain('process.cwd()), ".drizzle');
    expect(source).toContain("os.tmpdir()");
  });
});

describe("schema semantics", () => {
  const withSql = (extra: string) => {
    const dir = makeProject();
    fs.writeFileSync(path.join(dir, "drizzle", "0001_extra.sql"), extra);
    const journalFile = path.join(dir, "drizzle/meta/_journal.json");
    const journal = JSON.parse(fs.readFileSync(journalFile, "utf8"));
    journal.entries.push({ idx: journal.entries.length, version: "6", when: 1, tag: "0001_extra", breakpoints: true });
    fs.writeFileSync(journalFile, JSON.stringify(journal));
    const key = `m${String(journal.entries.length - 1).padStart(4, "0")}`;
    const mapping = path.join(dir, "drizzle/migrations.js");
    fs.writeFileSync(
      mapping,
      fs
        .readFileSync(mapping, "utf8")
        .replace("0001_gym_profiles.sql';", `0001_gym_profiles.sql';\nimport ${key} from './0001_extra.sql';`)
        .replace(/(\s*)\}\s*\}\s*$/, `,\n${key}$1}\n}`),
    );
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
