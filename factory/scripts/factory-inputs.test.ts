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
  /** The time in ms each test took in its last run, which the next run is ordered by. */
  const timings = path.join(cache, "factory-timings.json");
  return { dir, write, remove, git, run, timings };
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

  test.each<[string, string, Record<string, string>]>([
    ["factory/factory.json", 'import { path } from "./lib";', { "factory/scripts/lib.ts": 'export const path = "../factory.json";\n' }],
    ["factory/agents/x/agent.md", 'const dir = ["..", "agents"].join("/");', {}],
    ["factory/workflows/w.ts", 'const dir = ["..", "workflows"].join("/");', {}],
  ])("%s reaches the tests that reach a file naming it, and no other", (file, naming, helpers) => {
    const repo = makeRepo(
      { names: { source: testFile("", naming), entry: {} }, other: { source: testFile(""), entry: {} } },
      {
        ...helpers,
        [file]: "{}\n",
      },
    );
    repo.write(file, "{ }\n");
    expect(repo.run()).toMatchObject({ code: 0, reached: 1, ran: 1 });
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

  test.each<[string, Entry | undefined]>([
    ["in its copy", {}],
    ["in the checkout", { live: true }],
  ])("a test that runs %s leaves nothing in the temporary folder, passing or failing", (_where, entry) => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "factory-left-"));
    dirs.push(temp);
    const leaves = (end: string) => ({
      source: testFile(`fs.mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "left-"));\n${end}`),
      entry,
    });
    const repo = makeRepo({ passes: leaves(""), fails: leaves("expect(1).toBe(2);") });
    expect(repo.run(["--all"], { TMPDIR: temp })).toMatchObject({ code: 1, ran: 2 });
    expect(fs.readdirSync(temp)).toEqual([]);
  });

  test("runs only the files it is given, and refuses one that is not a factory test", () => {
    const repo = fixture();
    expect(repo.run(["factory/scripts/script.test.ts"])).toMatchObject({ code: 0, reached: 1, ran: 1 });
    expect(repo.run(["factory/scripts/nope.test.ts"]).code).toBe(2);
  });

  test("runs at most TT_FACTORY_WORKERS files at once, and the slowest of the last run first", () => {
    const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "factory-log-")), "log");
    dirs.push(path.dirname(log));
    // Told to meet, a file waits for a second one to start, so how fast a loaded host starts each decides nothing.
    const logged = (name: string) =>
      testFile(
        `const at = (e) => fs.appendFileSync(${JSON.stringify(log)}, e + " ${name}\\n");
const started = () => fs.readFileSync(${JSON.stringify(log)}, "utf8").split("start").length - 1;
at("start");
for (let i = 0; process.env.MEET && started() < 2 && i < 600; i++) Bun.sleepSync(50);
Bun.sleepSync(300);
at("end");`,
      );
    const repo = makeRepo({
      a: { source: logged("a"), entry: {} },
      b: { source: logged("b"), entry: {} },
      c: { source: logged("c"), entry: {} },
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
    const file = (name: string) => `factory/scripts/${name}.test.ts`;
    repo.run(["--all"], { TT_FACTORY_WORKERS: "2", MEET: "1" });
    expect(starts().most).toBe(2);
    const recorded: Record<string, number> = JSON.parse(fs.readFileSync(repo.timings, "utf8"));
    expect(Object.keys(recorded).sort()).toEqual(["a", "b", "c"].map(file));
    // Every file slept 300 ms, so a time that was measured is at least that.
    expect(Math.min(...Object.values(recorded))).toBeGreaterThanOrEqual(300);
    fs.writeFileSync(repo.timings, JSON.stringify({ [file("a")]: 1000, [file("b")]: 3000, [file("c")]: 2000 }));
    repo.run(["--all"], { TT_FACTORY_WORKERS: "1", TT_CHECK_NO_CACHE: "1" });
    expect(starts()).toEqual({ most: 1, order: ["b", "c", "a"] });
  });
});

// The copy holds the working tree as it is and tracks what the index tracks, and building it writes through no path of
// either: a tracked path the working tree no longer has may lie behind a file or a link, or be a folder now.
describe("a working tree whose tracked paths changed kind", () => {
  const roots = ["d", "f.txt", "tool.ts", "other"];

  /** Every path under `top` with its kind and content, links unfollowed. */
  const shape = (dir: string, top: string): string[] => {
    const at = path.join(dir, top);
    const stat = fs.lstatSync(at, { throwIfNoEntry: false });
    if (!stat) return [];
    if (stat.isSymbolicLink()) return [`${top} -> ${fs.readlinkSync(at)}`];
    if (stat.isFile()) return [`${top} = ${fs.readFileSync(at, "utf8")}`];
    return fs
      .readdirSync(at)
      .sort()
      .flatMap((name) => shape(dir, `${top}/${name}`));
  };

  /** A repository with a listed test that records what its copy tracks and holds, and a folder outside it. */
  const kinds = (entry: Entry) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "factory-kinds-"));
    dirs.push(home);
    const seen = path.join(home, "seen.json");
    const outside = path.join(home, "outside");
    const kept = { "child.txt": "keep me\n", "sub/deep.txt": "keep me too\n", "deep.txt": "and me\n" };
    for (const [file, text] of Object.entries(kept)) {
      fs.mkdirSync(path.dirname(path.join(outside, file)), { recursive: true });
      fs.writeFileSync(path.join(outside, file), text);
    }
    const source = testFile(
      `const shape = (top) => {
        const stat = fs.lstatSync(top, { throwIfNoEntry: false });
        if (!stat) return [];
        if (stat.isSymbolicLink()) return [top + " -> " + fs.readlinkSync(top)];
        if (stat.isFile()) return [top + " = " + fs.readFileSync(top, "utf8")];
        return fs.readdirSync(top).sort().flatMap((name) => shape(top + "/" + name));
      };
      const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\\0").filter(Boolean);
      fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ tracked, held: ${JSON.stringify(roots)}.flatMap(shape) }));`,
    );
    const repo = makeRepo(
      { kinds: { source, entry } },
      {
        "d/child.txt": "child\n",
        "d/sub/deep.txt": "deep\n",
        "f.txt": "f\n",
        "tool.ts": "export {};\n",
        "other/child.txt": "other child\n",
        "other/sub/deep.txt": "other deep\n",
        "other/deep.txt": "other top\n",
      },
    );
    const at = (file: string) => path.join(repo.dir, file);
    /** Puts a link to `target`, a file holding `text` or a folder holding one, in place of what is at `file`. */
    const replace = (file: string, by: { link: string } | { file: string } | { folder: string }) => {
      fs.rmSync(at(file), { recursive: true, force: true });
      if ("link" in by) fs.symlinkSync(by.link, at(file));
      else if ("file" in by) repo.write(file, by.file);
      else repo.write(`${file}/${by.folder}`, "inner\n");
    };
    const check = () => {
      const run = repo.run(["--all"]);
      expect([run.code, run.out]).toEqual([0, expect.any(String)]);
      const got = JSON.parse(fs.readFileSync(seen, "utf8")) as { tracked: string[]; held: string[] };
      const real = repo.git("ls-files", "-z").split("\0").filter(Boolean);
      // With `names` the copy holds every file; without, the inputs alone, so only theirs are compared.
      const of = (files: string[]) => (entry.names ? files : files.filter((f) => roots.some((r) => f === r || f.startsWith(`${r}/`))));
      expect(of(got.tracked).sort()).toEqual(of(real).sort());
      for (const [file, text] of Object.entries(kept))
        expect([file, fs.readFileSync(path.join(outside, file), "utf8")]).toEqual([file, text]);
      return { held: got.held, real: roots.flatMap((top) => shape(repo.dir, top)) };
    };
    return { repo, outside, replace, check, at };
  };
  type Kinds = ReturnType<typeof kinds>;

  const stagedThenRestored = (k: Kinds, file: string, by: Parameters<Kinds["replace"]>[1]) => {
    k.replace(file, by);
    k.repo.git("add", "-A");
    k.repo.git("restore", "--source=HEAD", "--worktree", "--", file);
  };

  const changes: [string, (k: Kinds) => void][] = [
    ["a folder is a link to a folder outside", (k) => k.replace("d", { link: k.outside })],
    ["a folder is a relative link to a folder outside", (k) => k.replace("d", { link: path.relative(k.repo.dir, k.outside) })],
    ["a nested folder is a link outside", (k) => k.replace("d/sub", { link: k.outside })],
    ["a folder is a link to another tracked folder", (k) => k.replace("d", { link: "other" })],
    ["a folder is a link to nothing", (k) => k.replace("d", { link: "nowhere" })],
    ["a folder is a file", (k) => k.replace("d", { file: "now a file\n" })],
    ["a file is a folder", (k) => k.replace("f.txt", { folder: "inner.txt" })],
    ["a file is a folder of folders", (k) => k.replace("d/child.txt", { folder: "a/b/c.txt" })],
    ["a file is a link to a folder outside", (k) => k.replace("f.txt", { link: k.outside })],
    ["a script is a folder", (k) => k.replace("tool.ts", { folder: "inner.ts" })],
    [
      "a link to a folder is staged, and the folder is back",
      (k) => {
        k.replace("d", { link: k.outside });
        k.repo.git("add", "-A");
        fs.rmSync(k.at("d"));
        k.repo.write("d/child.txt", "child\n");
      },
    ],
    [
      "a file in a folder's place is staged, and the folder is back",
      (k) => {
        k.replace("d", { file: "x\n" });
        k.repo.git("add", "-A");
        fs.rmSync(k.at("d"));
        k.repo.write("d/child.txt", "child\n");
      },
    ],
    [
      "a folder in a file's place is staged, and the file is back",
      (k) => {
        k.replace("f.txt", { folder: "inner.txt" });
        k.repo.git("add", "-A");
        k.replace("f.txt", { file: "f\n" });
      },
    ],
    ["a deletion is staged, and the file is back", (k) => stagedThenRestored(k, "f.txt", { file: "changed\n" })],
    [
      "a folder is a link and Git was told to assume it unchanged",
      (k) => {
        k.repo.git("update-index", "--assume-unchanged", "d/child.txt");
        k.replace("d", { link: k.outside });
      },
    ],
    [
      "a folder is a link and the file is marked skip-worktree",
      (k) => {
        k.repo.git("update-index", "--skip-worktree", "d/child.txt");
        k.replace("d", { link: k.outside });
      },
    ],
  ];

  test.each(changes)("%s: the copy holds it so, and nothing outside is written", (_name, change) => {
    const k = kinds({ reads: roots });
    change(k);
    const { held, real } = k.check();
    expect(held).toEqual(real);
  });

  // With `names` the files that are not inputs are there empty, so only the tracked names are compared.
  test.each(changes)("%s: with names, the copy tracks the same files and nothing outside is written", (_name, change) => {
    const k = kinds({ names: true });
    change(k);
    k.check();
  });

  test("a folder replaced by a link that is ignored writes nothing outside", () => {
    const k = kinds({ names: true });
    k.repo.write(".git/info/exclude", "d\n");
    k.replace("d", { link: k.outside });
    k.check();
  });

  test.each<[string, Entry]>([
    ["read", { reads: ["vendor"] }],
    ["only named", { names: true }],
  ])("a tracked submodule that is %s is tracked in the copy", (_name, entry) => {
    const repo = makeRepo({
      sub: { source: testFile('expect(execFileSync("git", ["ls-files", "vendor"], { encoding: "utf8" })).toBe("vendor/x\\n");'), entry },
    });
    fs.mkdirSync(path.join(repo.dir, "vendor/x"), { recursive: true });
    repo.git("update-index", "--add", "--cacheinfo", `160000,${repo.git("rev-parse", "HEAD").trim()},vendor/x`);
    expect(repo.run(["--all"])).toMatchObject({ code: 0, ran: 1 });
  });
});

// The snapshot a check makes of the working tree is scratch: an unstaged or untracked file (a personal export, say)
// must not stay behind as a Git object.
describe("what a run writes to Git's object store", () => {
  type Repo = ReturnType<typeof makeRepo>;
  const stored = (dir: string, id: string) => spawnSync("git", ["cat-file", "-e", id], { cwd: dir, env }).status === 0;
  const idOf = (dir: string, text: string) =>
    execFileSync("git", ["hash-object", "--stdin"], { cwd: dir, env, input: text, encoding: "utf8" }).trim();

  /** Changes the working tree every way that yields a blob Git does not have, and returns their contents. */
  const unpublished = (repo: Repo): string[] => {
    repo.write("export.csv", "untracked\n");
    repo.write("private/deep/export.json", "untracked, nested\n");
    repo.write("app/index.tsx", "unstaged edit\n");
    fs.symlinkSync("untracked link target", path.join(repo.dir, "link"));
    repo.write("intent.txt", "intent to add\n");
    repo.git("add", "-N", "intent.txt");
    repo.write("staged.txt", "staged\n");
    repo.git("add", "staged.txt");
    repo.write("staged.txt", "edited after staging\n");
    return ["untracked\n", "untracked, nested\n", "unstaged edit\n", "untracked link target", "intent to add\n", "edited after staging\n"];
  };
  const suite = () =>
    makeRepo(
      {
        reader: { source: testFile(reads("export.csv", "untracked\n")), entry: { reads: ["export.csv"] } },
        idle: { source: testFile(""), entry: {} },
      },
      { "app/index.tsx": "export {};\n" },
    );
  const expectNone = (dir: string, texts: string[]) => expect(texts.filter((text) => stored(dir, idOf(dir, text)))).toEqual([]);

  test.each<[string, string[], number]>([
    ["that selects no test", ["factory/scripts/idle.test.ts"], 0],
    ["of the changed tests", [], 0],
    ["of every test", ["--all"], 0],
  ])("a run %s leaves no working-tree blob behind", (_name, args, code) => {
    const repo = suite();
    const texts = unpublished(repo);
    expectNone(repo.dir, texts);
    expect(repo.run(args)).toMatchObject({ code });
    expectNone(repo.dir, texts);
  });

  test("a failing run and a cached one leave none either", () => {
    const repo = suite();
    const texts = unpublished(repo);
    repo.write("export.csv", "changed, so reader fails\n");
    expect(repo.run(["--all"])).toMatchObject({ code: 1 });
    expect(repo.run(["--all"])).toMatchObject({ code: 1, passed: 1 });
    expectNone(repo.dir, [...texts, "changed, so reader fails\n"]);
  });

  test("in a linked worktree of a clone that borrows its objects, the copy reads them and none is written", () => {
    const origin = suite();
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "factory-shared-"));
    dirs.push(home);
    const clone = path.join(home, "clone");
    const linked = path.join(home, "linked");
    origin.git("clone", "-q", "--shared", ".", clone);
    origin.git("-C", clone, "worktree", "add", "-q", "--detach", linked, "origin/main");
    fs.writeFileSync(path.join(linked, "export.csv"), "untracked\n");
    const r = spawnSync(process.execPath, [runner, "--all"], {
      cwd: linked,
      env: { ...env, TT_CHECK_CACHE_DIR: path.join(home, "cache") },
      encoding: "utf8",
    });
    expect([r.status, r.stdout + r.stderr]).toEqual([0, expect.stringContaining("2 ran")]);
    expectNone(linked, ["untracked\n"]);
  });
});

// Without a main to compare with, the branch's commits cannot be told from main's, so nothing may be left out.
describe("no merge base with origin/main", () => {
  type Repo = ReturnType<typeof fixture>;
  const orphan = (r: Repo) => r.git("commit-tree", r.git("rev-parse", "HEAD^{tree}").trim(), "-m", "unrelated").trim();
  const baselines: [string, (repo: Repo) => void][] = [
    ["no origin/main", (r) => r.git("update-ref", "-d", "refs/remotes/origin/main")],
    ["an origin/main that shares no history", (r) => r.git("update-ref", "refs/remotes/origin/main", orphan(r))],
    ["a clone cut off above the merge base", (r) => r.write(".git/shallow", r.git("rev-parse", "HEAD"))],
    ["an origin/main naming a commit that is missing", (r) => r.write(".git/refs/remotes/origin/main", `${"1".repeat(40)}\n`)],
    [
      "only a local branch called main",
      (r) => {
        r.git("update-ref", "-d", "refs/remotes/origin/main");
        r.git("branch", "-f", "main", "HEAD");
      },
    ],
  ];
  const states = ["clean", "with an unrelated edit"];

  test.each(baselines.flatMap(([name, breakBaseline]) => states.map((state) => [name, state, breakBaseline] as const)))(
    "%s, %s: every test is selected, so a committed failure is seen",
    (_name, state, breakBaseline) => {
      const repo = fixture();
      repo.git("checkout", "-q", "-b", "feature");
      repo.write("knip.jsonc", "{ }");
      repo.git("commit", "-qam", "breaks the config test");
      breakBaseline(repo);
      if (state !== "clean") repo.write("README.md", "unrelated\n");
      expect(repo.run()).toMatchObject({ code: 1, reached: 3, ran: 3 });
    },
  );
});

// Bun's own limit is 5 s a test, which tests that start processes pass on a loaded host (#148).
test("the runner gives each test more than 5 s, in a copy and in the checkout", () => {
  const slow = 'import { test } from "bun:test";\ntest("t", async () => { await Bun.sleep(5500); });\n';
  const repo = makeRepo({
    copied: { source: slow, entry: {} },
    live: { source: slow, entry: { live: true } },
    unlisted: { source: slow },
  });
  expect(repo.run(["--all"])).toMatchObject({ code: 0, ran: 3 });
});
