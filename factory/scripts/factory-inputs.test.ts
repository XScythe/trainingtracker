// A local check runs only the factory tests a change can reach, read from what each test's code names
// (scripts/factory-inputs.ts), and skips a file that passed before with the same inputs (scripts/factory-tests.ts).
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  affectedTests,
  analyseFactoryTests,
  changedPackages,
  type FactoryTest,
  keyFiles,
  literals,
  packagesUsed,
  pathsNamed,
  repoIndex,
  type Source,
} from "../../scripts/factory-inputs";
import { pool } from "../../scripts/factory-tests";

setDefaultTimeout(60_000); // the runner tests start Bun processes

const REPO = [
  "bun.lock",
  "package.json",
  "knip.jsonc",
  "factory/factory.json",
  "factory/workflows/trainingtracker-factory.ts",
  "factory/agents/reviewer/agent.md",
  "factory/scripts/lib.ts",
  "factory/scripts/runs.ts",
  "factory/scripts/runs.test.ts",
  "factory/scripts/knip-gate.test.ts",
  "factory/scripts/migrations.test.ts",
  "factory/scripts/harness.ts",
  "factory/scripts/flows.test.ts",
  "scripts/check-migrations.ts",
  "drizzle/0000_init.sql",
  "drizzle/meta/_journal.json",
  "src/data/schema.ts",
  "src/domain/units.ts",
  "app/index.tsx",
  "docs/guide.md",
  ".github/workflows/maestro.yml",
  "modules/create-document/android/src/main/Module.kt",
];
const repo = repoIndex(REPO);
const dependencies = new Set(["knip", "effect", "typescript"]);

const tests: Source[] = [
  { file: "factory/scripts/runs.test.ts", source: 'import { runs } from "./runs";\nconst branch = "main";' },
  { file: "factory/scripts/knip-gate.test.ts", source: 'const knip = ["bun", "x", "knip"];\nread(join(root, "knip.jsonc"));' },
  { file: "factory/scripts/migrations.test.ts", source: 'run(join(root, "scripts/check-migrations.ts"));' },
  { file: "factory/scripts/flows.test.ts", source: 'import { harness } from "./harness";\nconst fixture = "app/index.tsx";' },
];
const scripts: Source[] = [
  { file: "factory/scripts/runs.ts", source: 'import { gh } from "./lib";' },
  { file: "factory/scripts/lib.ts", source: "export const gh = () => 1;" },
  {
    file: "factory/scripts/harness.ts",
    source: 'import { Effect } from "effect";\nconst file = join(factoryDir, "workflows", "trainingtracker-factory.ts");',
  },
  { file: "scripts/check-migrations.ts", source: 'const dir = "drizzle";\nconst schema = "src/data/schema.ts";' },
];
const analysed = analyseFactoryTests(tests, scripts, repo, dependencies);
const reached = (touched: string[], packages: string[] = []) => affectedTests(analysed, touched, new Set(packages));
const one = (file: string) => analysed.find((t) => t.file === file) as FactoryTest;

describe("what a factory test reads", () => {
  test("literals are quoted strings and the static parts of template literals", () => {
    expect(literals("a(\"x\"); b('y'); c(`${dir}/drizzle/${n}.sql`)")).toEqual(["x", "y", "", "/drizzle/", ".sql"]);
  });

  test("a bare name is looked for next to the script, then in each folder above it, then anywhere as a file", () => {
    expect(pathsNamed("workflows", "factory/scripts/harness.ts", repo)).toEqual(["factory/workflows"]);
    expect(pathsNamed("knip.jsonc", "factory/scripts/x.ts", repo)).toEqual(["knip.jsonc"]);
    expect(pathsNamed("_journal.json", "factory/scripts/x.ts", repo)).toEqual(["drizzle/meta/_journal.json"]);
    // Words that name branches or platforms are not taken for folders deep in the tree.
    expect(pathsNamed("main", "factory/scripts/x.ts", repo)).toEqual([]);
    expect(pathsNamed("android", "factory/scripts/x.ts", repo)).toEqual([]);
  });

  test("a path names itself, its tail anywhere, and the folder before a glob's first wildcard", () => {
    expect(pathsNamed("drizzle/meta/_journal.json", "scripts/x.ts", repo)).toEqual(["drizzle/meta/_journal.json"]);
    expect(pathsNamed("meta/_journal.json", "scripts/x.ts", repo)).toEqual(["drizzle/meta/_journal.json"]);
    expect(pathsNamed("../../drizzle", "factory/scripts/x.ts", repo)).toEqual(["drizzle"]);
    expect(pathsNamed("drizzle/*.sql", "scripts/x.ts", repo)).toEqual(["drizzle"]);
    expect(pathsNamed("not a path", "scripts/x.ts", repo)).toEqual([]);
  });

  test("packages are what a source imports, and dependencies it names", () => {
    expect(
      packagesUsed('import { Schema } from "effect/Schema";\nimport ts from "typescript";\nrun("knip");', dependencies).sort(),
    ).toEqual(["effect", "knip", "typescript"]);
    expect(
      packagesUsed('import fs from "node:fs";\nimport { test } from "bun:test";\nconst re = /from ["\'][./]*/;', dependencies),
    ).toEqual([]);
  });

  test("a test reads the scripts it reaches, transitively, and what their literals name", () => {
    expect([...one("factory/scripts/runs.test.ts").scripts].sort()).toEqual([
      "factory/scripts/lib.ts",
      "factory/scripts/runs.test.ts",
      "factory/scripts/runs.ts",
    ]);
    expect(one("factory/scripts/migrations.test.ts").inputs.paths).toContain("drizzle");
    expect(one("factory/scripts/flows.test.ts").inputs.packages).toEqual(["effect"]);
  });
});

describe("the factory tests a change reaches", () => {
  test("a script reaches the tests that import or run it, through other scripts", () => {
    expect(reached(["factory/scripts/lib.ts"])).toEqual(["factory/scripts/runs.test.ts"]);
    expect(reached(["scripts/check-migrations.ts"])).toEqual(["factory/scripts/migrations.test.ts"]);
    expect(reached(["factory/scripts/knip-gate.test.ts"])).toEqual(["factory/scripts/knip-gate.test.ts"]);
  });

  test("a deleted script reaches the tests that still name it", () => {
    expect(reached(["factory/scripts/gone.ts"])).toEqual([]);
    const naming = analyseFactoryTests(
      [{ file: "factory/scripts/gone.test.ts", source: 'import { x } from "./gone";' }],
      scripts,
      repo,
      dependencies,
    );
    expect(affectedTests(naming, ["factory/scripts/gone.ts"], new Set())).toEqual(["factory/scripts/gone.test.ts"]);
  });

  test("a config, a migration or the schema reaches the tests that name it or its folder", () => {
    expect(reached(["knip.jsonc"])).toEqual(["factory/scripts/knip-gate.test.ts"]);
    expect(reached(["drizzle/0001_new.sql"])).toEqual(["factory/scripts/migrations.test.ts"]);
    expect(reached(["src/data/schema.ts"])).toEqual(["factory/scripts/migrations.test.ts"]);
  });

  test("app code, docs and Maestro flows reach none, even where a test names them as fixtures", () => {
    expect(reached(["app/index.tsx", "src/domain/units.ts", "docs/guide.md", ".maestro/home.yaml"])).toEqual([]);
  });

  test("a bun.lock change reaches the tests whose packages changed version", () => {
    expect(reached(["bun.lock"], ["effect"])).toEqual(["factory/scripts/flows.test.ts"]);
    expect(reached(["bun.lock"], ["react"])).toEqual([]);
  });

  test("the workflows, an agent's brief or the factory's config reach every test", () => {
    for (const file of ["factory/workflows/trainingtracker-factory.ts", "factory/agents/reviewer/agent.md", "factory/factory.json"])
      expect(reached([file])).toHaveLength(tests.length);
  });

  test("a test's key files are exactly what would reach it", () => {
    const keyed = keyFiles(one("factory/scripts/migrations.test.ts"), REPO);
    expect(keyed).toEqual([
      "drizzle/0000_init.sql",
      "drizzle/meta/_journal.json",
      "factory/agents/reviewer/agent.md",
      "factory/factory.json",
      "factory/scripts/migrations.test.ts",
      "factory/workflows/trainingtracker-factory.ts",
      "scripts/check-migrations.ts",
      "src/data/schema.ts",
    ]);
    for (const file of REPO)
      expect([file, keyed.includes(file)]).toEqual([file, reached([file]).includes("factory/scripts/migrations.test.ts")]);
  });
});

describe("bun.lock versions", () => {
  const lock = (effect: string) =>
    `{\n  "packages": {\n    "effect": ["effect@${effect}", "", {}, "sha"],\n    "@expo/cli": ["@expo/cli@1.0.0", "", {}, "sha"],\n  }\n}\n`;
  test("a package changed when its pinned version did, or only one side pins it", () => {
    expect([...changedPackages(lock("3.1.0"), lock("3.2.0"))]).toEqual(["effect"]);
    expect([...changedPackages(lock("3.1.0"), lock("3.1.0"))]).toEqual([]);
    expect([...changedPackages("", lock("3.1.0"))].sort()).toEqual(["@expo/cli", "effect"]);
  });
});

describe("the pool", () => {
  test("runs every item, at most `workers` at once, starting them in the order given", async () => {
    let running = 0;
    let most = 0;
    const started: string[] = [];
    await pool(["a", "b", "c", "d", "e"], 2, async (item) => {
      started.push(item);
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 10));
      running--;
    });
    expect(started).toEqual(["a", "b", "c", "d", "e"]);
    expect(most).toBe(2);
  });
});

describe("factory-tests.ts in a repository", () => {
  const runner = path.resolve(import.meta.dir, "../../scripts/factory-tests.ts");
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });
  const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1", CI: "", TT_CHECK_NO_CACHE: "" };
  const write = (dir: string, file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const makeRepo = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "factory-tests-"));
    const cache = fs.mkdtempSync(path.join(os.tmpdir(), "factory-cache-"));
    dirs.push(dir, cache);
    write(dir, "package.json", JSON.stringify({ name: "fixture", private: true }));
    write(dir, "factory/scripts/check-workflows.ts", "");
    write(dir, "factory/scripts/a.ts", "export const a = 1;\n");
    write(
      dir,
      "factory/scripts/a.test.ts",
      'import { expect, test } from "bun:test";\nimport { a } from "./a";\ntest("a", () => expect(a).toBe(1));\n',
    );
    write(
      dir,
      "factory/scripts/b.test.ts",
      'import { expect, test } from "bun:test";\nimport { readFileSync } from "node:fs";\ntest("b", () => expect(readFileSync("knip.jsonc", "utf8")).toBe("{}"));\n',
    );
    write(dir, "knip.jsonc", "{}");
    write(dir, "app/index.tsx", "export {};\n");
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir, env });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "add", "-A"], { cwd: dir, env });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "base"], { cwd: dir, env });
    const run = (...args: string[]) => {
      const r = spawnSync(process.execPath, [runner, ...args], { cwd: dir, env: { ...env, TT_CHECK_CACHE_DIR: cache }, encoding: "utf8" });
      return { code: r.status, out: r.stdout + r.stderr, summary: /summary: (.*)/.exec(r.stdout)?.[1] ?? "" };
    };
    return { dir, run };
  };

  test("a file that passed is skipped until one of its inputs changes; another file's inputs do not matter", () => {
    const { dir, run } = makeRepo();
    expect(run("--all").summary).toContain("0 passed before with the same inputs, 2 ran");
    expect(run("--all").summary).toContain("2 passed before with the same inputs, 0 ran");
    write(dir, "app/index.tsx", "export const changed = 1;\n");
    expect(run("--all").summary).toContain("2 passed before with the same inputs, 0 ran");
    write(dir, "factory/scripts/a.ts", "export const a = 1; // touched\n");
    expect(run("--all").summary).toContain("1 passed before with the same inputs, 1 ran");
    write(dir, "knip.jsonc", "{ }");
    const failing = run("--all");
    expect(failing.code).toBe(1);
    expect(failing.out).toContain("✗ factory/scripts/b.test.ts failed");
    // A failure is never recorded as a pass.
    expect(run("factory/scripts/b.test.ts").summary).toContain("0 passed before with the same inputs, 1 ran");
  });

  test("runs only the files it is given, and refuses one that is not a factory test", () => {
    const { run } = makeRepo();
    expect(run("factory/scripts/a.test.ts").summary).toContain("1 of 2 files reached");
    expect(run("factory/scripts/nope.test.ts").code).toBe(2);
  });
});
