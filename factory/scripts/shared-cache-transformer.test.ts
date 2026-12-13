import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, test } from "bun:test";

type Options = { config: { rootDir: string; cwd: string }; configString: string; instrument: boolean };
type Transformer = {
  getCacheKey(source: string, sourcePath: string, options: Options): string;
  getCacheKeyAsync(source: string, sourcePath: string, options: Options): Promise<string>;
};

const repo = path.resolve(__dirname, "../..");
// Babel, loaded below, rewrites stack traces by installing its own `Error.prepareStackTrace` and raising
// `Error.stackTraceLimit`. `bun test` runs every file in one process, so put them back for the files after this one:
// with Babel's in place, `Error.captureStackTrace` throws on any object that is not an Error, which breaks vite.
const errorBefore = (["prepareStackTrace", "stackTraceLimit"] as const).map((key) => [key, Reflect.get(Error, key)] as const);
afterAll(() => {
  for (const [key, value] of errorBefore) Reflect.set(Error, key, value);
});
const jestConfig = require(path.join(repo, "jest.config.js")) as { transform: Record<string, [string, object]> };
const [transformerPath, transformerOptions] = Object.values(jestConfig.transform)[0];
const transformer = (require(transformerPath) as { createTransformer(options: object): Transformer }).createTransformer(transformerOptions);

/** A scratch checkout holding the real Babel config and migrations, plus `files`. */
const checkout = (files: Record<string, string> = {}) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "jest-key-")));
  fs.copyFileSync(path.join(repo, "babel.config.js"), path.join(root, "babel.config.js"));
  fs.cpSync(path.join(repo, "drizzle"), path.join(root, "drizzle"), { recursive: true });
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
};

/** The cache keys Jest would ask for when it transforms `file` in the checkout at `root`. */
const keys = async (root: string, file: string) => {
  const sourcePath = path.join(root, file);
  const source = fs.readFileSync(sourcePath, "utf8");
  const options = (instrument: boolean) => ({
    config: { rootDir: root, cwd: root },
    configString: JSON.stringify({ rootDir: root }),
    instrument,
  });
  return {
    plain: transformer.getCacheKey(source, sourcePath, options(false)),
    plainAsync: await transformer.getCacheKeyAsync(source, sourcePath, options(false)),
    covered: transformer.getCacheKey(source, sourcePath, options(true)),
    coveredAsync: await transformer.getCacheKeyAsync(source, sourcePath, options(true)),
  };
};

/** Every key of `importer` changes when `inlined` is edited, and comes back when the edit is undone. */
const expectKeyed = async (root: string, importer: string, inlined: string) => {
  const file = path.join(root, inlined);
  const before = await keys(root, importer);
  const original = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, `${original}\n-- edited`);
  const edited = await keys(root, importer);
  for (const kind of ["plain", "plainAsync", "covered", "coveredAsync"] as const)
    expect([inlined, kind, edited[kind] === before[kind]]).toEqual([inlined, kind, false]);
  fs.writeFileSync(file, original);
  expect(await keys(root, importer)).toEqual(before);
};

const migrationImports = [
  ...fs.readFileSync(path.join(repo, "drizzle/migrations.js"), "utf8").matchAll(/^import .* from '(.*\.sql)';$/gm),
].map((m) => path.join("drizzle", m[1]));

describe("shared jest transform cache key", () => {
  test("covers every SQL file drizzle/migrations.js inlines", async () => {
    expect(migrationImports).toEqual(
      fs
        .readdirSync(path.join(repo, "drizzle"))
        .filter((f) => f.endsWith(".sql"))
        .sort()
        .map((f) => path.join("drizzle", f)),
    );
    const root = checkout();
    for (const sql of migrationImports) await expectKeyed(root, "drizzle/migrations.js", sql);
  });

  test("covers an inlined import in any module, however it is quoted and whatever precedes it", async () => {
    const root = checkout({
      "src/double.ts": 'import sql from "../drizzle/0000_long_stryfe.sql";\nexport default sql;\n',
      "src/commented.ts": "/* it's inlined */ import sql from '../drizzle/0001_gym_profiles.sql';\nexport default sql;\n",
      "src/split.ts": "import sql from\n  '../drizzle/0002_exercise_library_edits.sql';\nexport default sql;\n",
      "src/odd name.ts": `import sql from "./it's a query.sql";\nexport default sql;\n`,
      "src/it's a query.sql": "SELECT 1;",
    });
    await expectKeyed(root, "src/double.ts", "drizzle/0000_long_stryfe.sql");
    await expectKeyed(root, "src/commented.ts", "drizzle/0001_gym_profiles.sql");
    await expectKeyed(root, "src/split.ts", "drizzle/0002_exercise_library_edits.sql");
    await expectKeyed(root, "src/odd name.ts", "src/it's a query.sql");
  });

  test("covers whatever extensions babel.config.js inlines", async () => {
    const root = checkout({
      "babel.config.js": 'module.exports = () => ({ plugins: [["inline-import", { extensions: [".sql", ".txt"] }]] });\n',
      "src/note.ts": 'import note from "./note.txt";\nexport default note;\n',
      "src/note.txt": "hello",
    });
    await expectKeyed(root, "src/note.ts", "src/note.txt");
  });

  test("two checkouts with the same files still share their entries", async () => {
    const [a, b] = [checkout(), checkout()];
    expect((await keys(a, "drizzle/migrations.js")).plain).toBe((await keys(b, "drizzle/migrations.js")).plain);
  });
});
