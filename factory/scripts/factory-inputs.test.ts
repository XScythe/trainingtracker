// What a local check observes of `bun scripts/factory-tests.ts`: which factory tests a change reaches, which of those
// passed before with the same inputs, and how they are scheduled. Each case runs the runner in a fixture repository.
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

setDefaultTimeout(120_000); // every case starts Bun processes

const runner = path.resolve(import.meta.dir, "../../scripts/factory-tests.ts");
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const env: Record<string, string | undefined> = {
  ...process.env,
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: "1",
  CI: "",
  TT_CHECK_NO_CACHE: "",
  TT_FACTORY_WORKERS: "",
};
// A git hook's variables would point the fixture's Git at the real repository.
for (const name of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|PREFIX|OBJECT_DIRECTORY)$/.test(name)) delete env[name];

/** A test file that passes when `body` returns without throwing. */
const testFile = (body: string, imports = "") =>
  `import { expect, test } from "bun:test";\nimport fs from "node:fs";\nimport { execFileSync } from "node:child_process";\n${imports}\ntest("t", () => {\n${body}\n});\n`;
const reads = (file: string, text: string) => `expect(fs.readFileSync(${JSON.stringify(file)}, "utf8")).toBe(${JSON.stringify(text)});`;

type Entry = { reads?: string[]; names?: boolean; live?: boolean };
type Fixture = Record<string, { source: string; entry?: Entry }>;

const makeRepo = (tests: Fixture, files: Record<string, string> = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "factory-tests-"));
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), "factory-cache-"));
  dirs.push(dir, cache);
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const remove = (file: string) => fs.rmSync(path.join(dir, file));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir, env, encoding: "utf8" });
  const table: Record<string, Entry> = {};
  for (const [name, t] of Object.entries(tests)) {
    write(`factory/scripts/${name}.test.ts`, t.source);
    if (t.entry) table[`factory/scripts/${name}.test.ts`] = t.entry;
  }
  write("factory/test-inputs.json", JSON.stringify(table));
  write("factory/scripts/check-workflows.ts", "");
  write("package.json", JSON.stringify({ name: "fixture", private: true }));
  write("bun.lock", "{}\n");
  write(".gitignore", "ignored/\n");
  for (const [file, text] of Object.entries(files)) write(file, text);
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "base");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  const run = (args: string[] = [], extra: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [runner, ...args], {
      cwd: dir,
      env: { ...env, TT_CHECK_CACHE_DIR: cache, ...extra },
      encoding: "utf8",
    });
    const summary = /summary: (.*)/.exec(r.stdout)?.[1] ?? "";
    const count = (of: RegExp) => Number(of.exec(summary)?.[1] ?? Number.NaN);
    return {
      code: r.status,
      out: r.stdout + r.stderr,
      reached: count(/(\d+) of \d+ files reached/),
      passed: count(/(\d+) passed before/),
      ran: count(/(\d+) ran/),
    };
  };
  return { dir, write, remove, git, run };
};

/** One listed test per input kind, each passing on the base. */
const fixture = () =>
  makeRepo(
    {
      script: { source: testFile("expect(a).toBe(1);", 'import { a } from "./a";'), entry: {} },
      config: { source: testFile(reads("knip.jsonc", "{}")), entry: { reads: ["knip.jsonc"] } },
      folder: {
        source: testFile('expect(fs.readdirSync("drizzle").sort()).toEqual(["0000.sql"]);'),
        entry: { reads: ["drizzle"] },
      },
    },
    {
      "factory/scripts/a.ts": 'export { a } from "./b";\n',
      "factory/scripts/b.ts": "export const a = 1;\n",
      "knip.jsonc": "{}",
      "drizzle/0000.sql": "",
      "app/index.tsx": "export {};\n",
      "README.md": "docs\n",
    },
  );

describe("the factory tests a change reaches", () => {
  test("none on an unchanged branch, or when no listed input changed", () => {
    const repo = fixture();
    expect(repo.run()).toMatchObject({ code: 0, reached: 0 });
    repo.write("app/index.tsx", "export const changed = 1;\n");
    repo.write("README.md", "more\n");
    repo.write("src/domain/new.ts", "export {};\n");
    expect(repo.run()).toMatchObject({ code: 0, reached: 0 });
  });

  // Every way Git can hold a change to a listed input. The test must run, and fail on what it now finds.
  type Repo = ReturnType<typeof fixture>;
  const changes: [string, (repo: Repo) => void][] = [
    ["a modification", (r) => r.write("knip.jsonc", "{ }")],
    ["an unstaged deletion", (r) => r.remove("knip.jsonc")],
    ["a staged deletion", (r) => r.git("rm", "-q", "knip.jsonc")],
    [
      "a committed deletion",
      (r) => {
        r.git("rm", "-q", "knip.jsonc");
        r.git("commit", "-qm", "x");
      },
    ],
    ["a staged rename away", (r) => r.git("mv", "knip.jsonc", "moved.jsonc")],
    [
      "a committed rename away",
      (r) => {
        r.git("mv", "knip.jsonc", "moved.jsonc");
        r.git("commit", "-qm", "x");
      },
    ],
    ["an untracked addition to a listed folder", (r) => r.write("drizzle/0001.sql", "")],
    [
      "a staged addition to a listed folder",
      (r) => {
        r.write("drizzle/0001.sql", "");
        r.git("add", "-A");
      },
    ],
    ["a script two imports away", (r) => r.write("factory/scripts/b.ts", "export const a = 2;\n")],
    ["a deleted imported script", (r) => r.remove("factory/scripts/b.ts")],
  ];
  test.each(changes)("%s of an input reaches its test, warm cache or not", (_name, change) => {
    const repo = fixture();
    expect(repo.run(["--all"])).toMatchObject({ code: 0, ran: 3 });
    change(repo);
    const after = repo.run();
    expect(after).toMatchObject({ code: 1, reached: 1, ran: 1, passed: 0 });
  });

  test.each([
    "bun.lock",
    "package.json",
    "tsconfig.json",
    "bunfig.toml",
    ".gitignore",
    "factory/factory.json",
    "factory/agents/x/agent.md",
    "factory/workflows/w.ts",
    // Files that change what another file means, at any depth.
    "app/.gitignore",
    ".gitattributes",
    "scripts/tsconfig.json",
    "modules/x/package.json",
  ])("%s reaches every listed test", (file) => {
    const repo = fixture();
    repo.run(["--all"]);
    // A nested resolution is a line like any other: the whole lockfile is an input.
    const json = file.endsWith("package.json") ? '{"name":"fixture","private":true,"version":"2"}' : "{}\n\n";
    repo.write(file, /\.(json|lock)$/.test(file) ? json : "# x\n");
    expect(repo.run()).toMatchObject({ code: 0, reached: 3, passed: 0, ran: 3 });
  });

  // bun.lock names these but does not hash them: an edit changes what is installed and leaves the lockfile alone.
  test.each<[string, object, string]>([
    ["a `file:` dependency", { dependencies: { x: "file:./vendor/x" } }, "vendor/x/index.js"],
    ["a `file:` override", { overrides: { eslint: "file:./tooling/stub" } }, "tooling/stub/index.js"],
    ["a `link:` dev dependency", { devDependencies: { x: "link:vendor/x" } }, "vendor/x/lib/a.js"],
    ["a patch", { patchedDependencies: { "x@1.0.0": "patches/x@1.0.0.patch" } }, "patches/x@1.0.0.patch"],
  ])("%s of package.json reaches every listed test", (_name, declared, file) => {
    const repo = makeRepo(
      { one: { source: testFile(""), entry: {} }, two: { source: testFile(""), entry: {} } },
      { "package.json": JSON.stringify({ name: "fixture", private: true, ...declared }), [file]: "1\n" },
    );
    expect(repo.run()).toMatchObject({ code: 0, reached: 0 });
    repo.write(file, "2\n");
    expect(repo.run()).toMatchObject({ code: 0, reached: 2, ran: 2 });
  });

  test("files loaded by any import form or extension, from any folder, are inputs without being listed", () => {
    const repo = makeRepo(
      {
        hook: { source: testFile("expect(hint).toBe(1);", 'import { hint } from "../../.claude/hooks/shell";'), entry: {} },
        dynamic: {
          source: testFile('expect(require("../../tests/support/t.js").t).toBe(1);'),
          entry: {},
        },
        data: { source: testFile("expect(data.n).toBe(1);", 'import data from "../../src/theme/tokens.json";'), entry: {} },
      },
      {
        ".claude/hooks/shell.ts": "export const hint = 1;\n",
        "tests/support/t.js": "module.exports = { t: 1 };\n",
        "src/theme/tokens.json": '{ "n": 1 }',
      },
    );
    repo.run(["--all"]);
    for (const [file, text] of [
      [".claude/hooks/shell.ts", "export const hint = 2;\n"],
      ["tests/support/t.js", "module.exports = { t: 2 };\n"],
      ["src/theme/tokens.json", '{ "n": 2 }'],
    ] as const) {
      repo.git("checkout", "-q", "--", ".");
      repo.write(file, text);
      expect([file, repo.run()]).toMatchObject([file, { code: 1, reached: 1, ran: 1 }]);
    }
  });

  test("a listed test finds nothing its entry does not cover, so no pass can rest on an unlisted file", () => {
    const repo = makeRepo({ sneaky: { source: testFile(reads("knip.jsonc", "{}")), entry: {} } }, { "knip.jsonc": "{}" });
    const r = repo.run(["--all"]);
    expect(r.code).toBe(1);
    expect(r.out).toContain("factory/test-inputs.json");
  });
});

describe("Git state a test reads", () => {
  test("names: the test sees which files the repository holds and which Git tracks, not what is in them", () => {
    const repo = makeRepo(
      {
        claims: {
          source: testFile('expect(execFileSync("git", ["ls-files", "app", "coverage"], { encoding: "utf8" })).toBe("app/index.tsx\\n");'),
          entry: { names: true },
        },
      },
      { "app/index.tsx": "export {};\n" },
    );
    expect(repo.run(["--all"])).toMatchObject({ code: 0, ran: 1 });
    repo.write("app/index.tsx", "export const edited = 1;\n");
    expect(repo.run()).toMatchObject({ reached: 0 });
    repo.write("app/new.tsx", "export {};\n");
    expect(repo.run()).toMatchObject({ code: 0, reached: 1, ran: 1 });
    // Tracking it changes what `git ls-files` says, though no file's content changed.
    repo.git("add", "app/new.tsx");
    expect(repo.run()).toMatchObject({ code: 1, reached: 1, ran: 1, passed: 0 });
  });

  test("a force-added ignored file in a listed folder changes the key though the working files did not", () => {
    const repo = makeRepo({
      coverage: {
        source: testFile('expect(execFileSync("git", ["ls-files", "ignored"], { encoding: "utf8" })).toBe("");'),
        entry: { reads: ["ignored"] },
      },
    });
    repo.write("ignored/report", "x");
    expect(repo.run(["--all"])).toMatchObject({ code: 0, ran: 1 });
    repo.git("add", "-f", "ignored/report");
    expect(repo.run(["--all"])).toMatchObject({ code: 1, ran: 1, passed: 0 });
  });

  // Expo Router's `[id].tsx` is also a Git glob: the copy tracks that file and not the ones the glob matches.
  test("a route's brackets in a tracked name track no other file", () => {
    const repo = makeRepo(
      {
        routes: {
          source: testFile('expect(execFileSync("git", ["ls-files", "app"], { encoding: "utf8" })).toBe("app/[id].tsx\\n");'),
          entry: { names: true },
        },
      },
      { "app/[id].tsx": "export {};\n" },
    );
    repo.write("app/i.tsx", "export {};\n");
    expect(repo.run(["--all"])).toMatchObject({ code: 0, ran: 1 });
  });

  // `git ls-files` lists what the index holds, whatever the working tree holds.
  test.each<[string, (repo: ReturnType<typeof makeRepo>) => void]>([
    ["deleted in the working tree only", (r) => r.remove("ignored/report")],
    [
      "added and then deleted without staging",
      (r) => {
        r.write("ignored/new", "x");
        r.git("add", "-f", "ignored/new");
        r.remove("ignored/new");
      },
    ],
  ])("a tracked file %s is still tracked in the copy", (_name, change) => {
    const listed = 'execFileSync("git", ["ls-files", "ignored"], { encoding: "utf8" })';
    const repo = makeRepo(
      {
        tracked: {
          source: testFile(
            `const held = ${listed}.split("\\n").filter(Boolean);\nexpect(held.filter((f) => !fs.existsSync(f))).toEqual([]);`,
          ),
          entry: { reads: ["ignored"] },
        },
      },
      {},
    );
    repo.write("ignored/report", "x");
    repo.git("add", "-f", "ignored/report");
    repo.git("commit", "-qm", "tracked");
    repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
    expect(repo.run(["--all"])).toMatchObject({ code: 0, ran: 1 });
    change(repo);
    expect(repo.run()).toMatchObject({ code: 1, reached: 1, ran: 1, passed: 0 });
  });

  test("a file untracked from the index but kept on disk changes the key, and the copy does not track it", () => {
    const repo = makeRepo(
      {
        kept: {
          source: testFile('expect(execFileSync("git", ["ls-files", "knip.jsonc"], { encoding: "utf8" })).toBe("knip.jsonc\\n");'),
          entry: { reads: ["knip.jsonc"] },
        },
      },
      { "knip.jsonc": "{}" },
    );
    expect(repo.run(["--all"])).toMatchObject({ code: 0, ran: 1 });
    repo.git("rm", "-q", "--cached", "knip.jsonc");
    expect(repo.run()).toMatchObject({ code: 1, reached: 1, ran: 1, passed: 0 });
  });

  // The real test and its real entry, in a fixture: a coverage report added past .gitignore fails it.
  test.each(["coverage/lcov.info", "coverage/nested/summary.json"])("coverage-untracked.test.ts fails once %s is force-added", (report) => {
    const real = (file: string) => fs.readFileSync(path.resolve(import.meta.dir, "../..", file), "utf8");
    const file = "factory/scripts/coverage-untracked.test.ts";
    const table: Record<string, Entry> = JSON.parse(real("factory/test-inputs.json"));
    const entry = table[file];
    const repo = makeRepo({ "coverage-untracked": { source: real(file), entry } }, { ".gitignore": "coverage/\n" });
    repo.write(report, "x");
    expect(repo.run(["--all"])).toMatchObject({ code: 0, ran: 1 });
    repo.git("add", "-f", report);
    expect(repo.run()).toMatchObject({ code: 1, reached: 1, ran: 1, passed: 0 });
  });

  test.each<[string, Entry | undefined]>([
    ["listed as live", { live: true }],
    ["not listed", undefined],
  ])("a test %s runs in the checkout on every run, so a moved origin/main is seen", (_name, entry) => {
    const repo = makeRepo(
      { main: { source: testFile('expect(execFileSync("git", ["show", "origin/main:x"], { encoding: "utf8" })).toBe("1");'), entry } },
      { x: "1" },
    );
    expect(repo.run()).toMatchObject({ code: 0, reached: 1, ran: 1 });
    expect(repo.run(["--all"])).toMatchObject({ code: 0, ran: 1, passed: 0 });
    repo.write("x", "2");
    repo.git("commit", "-qam", "x");
    repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
    repo.git("reset", "-q", "--hard", "HEAD~1");
    expect(repo.run()).toMatchObject({ code: 1, reached: 1, ran: 1 });
  });
});

describe("the runner", () => {
  test("skips a test that passed with the same inputs, never records a failure, and TT_CHECK_NO_CACHE runs all", () => {
    const repo = fixture();
    expect(repo.run(["--all"])).toMatchObject({ passed: 0, ran: 3 });
    expect(repo.run(["--all"])).toMatchObject({ passed: 3, ran: 0 });
    expect(repo.run(["--all"], { TT_CHECK_NO_CACHE: "1" })).toMatchObject({ passed: 0, ran: 3 });
    repo.write("knip.jsonc", "{ }");
    expect(repo.run(["--all"])).toMatchObject({ code: 1, passed: 2, ran: 1 });
    expect(repo.run(["--all"])).toMatchObject({ code: 1, passed: 2, ran: 1 });
  });

  test("runs only the files it is given, and refuses one that is not a factory test", () => {
    const repo = fixture();
    expect(repo.run(["factory/scripts/script.test.ts"])).toMatchObject({ code: 0, reached: 1, ran: 1 });
    expect(repo.run(["factory/scripts/nope.test.ts"]).code).toBe(2);
  });

  test("runs at most TT_FACTORY_WORKERS files at once, and the slowest of the last run first", () => {
    const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "factory-log-")), "log");
    dirs.push(path.dirname(log));
    const timed = (name: string, ms: number) =>
      testFile(
        `const at = (e) => fs.appendFileSync(${JSON.stringify(log)}, e + " ${name}\\n");\nat("start");\nBun.sleepSync(${ms});\nat("end");`,
      );
    const repo = makeRepo({
      a: { source: timed("a", 50), entry: {} },
      b: { source: timed("b", 1500), entry: {} },
      c: { source: timed("c", 700), entry: {} },
    });
    const starts = () => {
      let running = 0;
      let most = 0;
      const order: string[] = [];
      for (const line of fs.readFileSync(log, "utf8").trim().split("\n")) {
        const [event, name] = line.split(" ") as [string, string];
        running += event === "start" ? 1 : -1;
        most = Math.max(most, running);
        if (event === "start") order.push(name);
      }
      fs.rmSync(log);
      return { most, order };
    };
    repo.run(["--all"], { TT_FACTORY_WORKERS: "2" });
    expect(starts().most).toBe(2);
    repo.run(["--all"], { TT_FACTORY_WORKERS: "1", TT_CHECK_NO_CACHE: "1" });
    expect(starts()).toEqual({ most: 1, order: ["b", "c", "a"] });
  });
});
