// What a local check observes of `bun scripts/reached-tests.ts`: which test files a change reaches, and which of those passed
// before with the same inputs. Each case runs it in a fixture repository whose `test:unit` records the files it is given.
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkEnv } from "../../scripts/check";

setDefaultTimeout(60_000);

const runner = path.resolve(import.meta.dir, "../../scripts/reached-tests.ts");
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const env = checkEnv({ ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1", CI: "", TT_CHECK_NO_CACHE: "" });

const FILES = {
  "package.json": JSON.stringify({ name: "fixture", private: true, scripts: { "test:unit": "sh run.sh", jest: "sh jest.sh" } }),
  "run.sh": 'echo "$@" > .git/ran\n[ ! -e .git/fail ]\n',
  // Jest's report: `fails` failed, every other file passed.
  "jest.sh": `for a in "$@"; do case $a in --outputFile=*) out=\${a#*=} ;; tests/*) files="$files $a" ;; esac; done
echo $files > .git/ran
sep=; { printf '{"testResults":['; for f in $files; do s=passed; case $f in *fails*) s=failed ;; esac; printf '%s{"name":"%s","status":"%s"}' "$sep" "$PWD/$f" $s; sep=,; done; printf ']}'; } > "$out"
case "$files" in *fails*) exit 1 ;; esac
`,
  "src/a.test.ts": 'import { a } from "./a";\n',
  "src/a.ts": 'export { a } from "./deep";\n',
  "src/deep/index.ts": "export const a = 1;\n",
  "src/mock.test.ts": 'vi.mock("./mocked", () => ({}));\n',
  "src/mocked.ts": "export {};\n",
  "src/declared.test.ts": '// test-inputs: docs/guide.md\nimport fs from "node:fs";\n',
  "src/reader.test.ts": 'import "./reader";\n',
  "src/reader.ts": 'import fs from "node:fs";\n',
  "docs/guide.md": "guide\n",
  "docs/other.md": "other\n",
  "drizzle/0000.sql": "\n",
  "tests/fails.test.tsx": 'import "../src/a";\n',
  "tests/passes.test.tsx": 'import "../src/a";\n',
};

const makeRepo = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reached-tests-"));
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), "reached-cache-"));
  dirs.push(dir, cache);
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir, env });
  for (const [file, text] of Object.entries(FILES)) write(file, text);
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "base");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  /** Runs a suite; `ran` is the files its runner was given. */
  const run = (suite = "unit", args: string[] = [], extra: Record<string, string> = {}) => {
    fs.rmSync(path.join(dir, ".git/ran"), { force: true });
    const r = spawnSync(process.execPath, [runner, suite, ...args], {
      cwd: dir,
      env: { ...env, TT_CHECK_CACHE_DIR: cache, ...extra },
      encoding: "utf8",
    });
    const ran = fs.existsSync(path.join(dir, ".git/ran")) ? fs.readFileSync(path.join(dir, ".git/ran"), "utf8").trim() : "";
    const failed = /^summary: .*, failed: (.+)$/m.exec(r.stdout)?.[1];
    return {
      ...(failed && { failed }),
      code: r.status,
      ran: ran
        .split(" ")
        .filter(Boolean)
        .map((f) => path.basename(f).split(".")[0] ?? "")
        .sort(),
    };
  };
  return { dir, write, git, run };
};
const EVERY = ["a", "declared", "mock", "reader"];

describe("the unit tests a change reaches", () => {
  test("none on an unchanged branch; all of them with --all, or without a merge base", () => {
    const repo = makeRepo();
    expect(repo.run()).toEqual({ code: 0, ran: [] });
    expect(repo.run("unit", ["--all"], { TT_CHECK_NO_CACHE: "1" })).toEqual({ code: 0, ran: EVERY });
    repo.git("update-ref", "-d", "refs/remotes/origin/main");
    expect(repo.run().ran).toEqual(EVERY);
  });

  // `reader` reaches a file that reads others and does not say which, so every change reaches it.
  test.each<[string, string[]]>([
    ["src/deep/index.ts", ["a", "reader"]],
    ["src/mocked.ts", ["mock", "reader"]],
    ["src/deep.ts", ["a", "reader"]], // it would be imported in place of src/deep/index.ts
    ["docs/guide.md", ["declared", "reader"]],
    ["docs/other.md", ["reader"]],
    ["src/unused.ts", ["reader"]],
    ["drizzle/0000.sql", EVERY],
    ["babel.config.js", EVERY],
    ["bunfig.toml", EVERY],
    ["knip.jsonc", ["reader"]],
    [".oxlintrc.json", ["reader"]],
  ])("a change to %s", (file, reached) => {
    const repo = makeRepo();
    repo.write(file, file.endsWith(".toml") ? "\n" : "// changed\n");
    expect(repo.run()).toEqual({ code: 0, ran: reached });
  });

  test("bunfig.toml configures the unit tests, not the screen tests", () => {
    const repo = makeRepo();
    repo.write("bunfig.toml", "# changed\n");
    expect(repo.run("screen").ran).toEqual([]);
    repo.write("babel.config.js", "// changed\n");
    expect(repo.run("screen").ran).toEqual(["fails", "passes"]);
  });

  test("a deleted or renamed import reaches its importer", () => {
    const repo = makeRepo();
    repo.git("mv", "src/deep/index.ts", "src/moved.ts");
    expect(repo.run().ran).toContain("a");
  });
});

describe("what passed before", () => {
  test("is skipped while its inputs are the same, on any commit, and TT_CHECK_NO_CACHE runs it again", () => {
    const repo = makeRepo();
    repo.write("src/mocked.ts", "export const m = 1;\n");
    expect(repo.run().ran).toEqual(["mock", "reader"]);
    repo.git("commit", "-qam", "change");
    expect(repo.run().ran).toEqual([]);
    expect(repo.run("unit", [], { TT_CHECK_NO_CACHE: "1" }).ran).toEqual(["mock", "reader"]);
    repo.write("src/deep/index.ts", "export const a = 2;\n");
    expect(repo.run().ran).toEqual(["a", "reader"]);
  });

  test("a failed unit run records no pass", () => {
    const repo = makeRepo();
    repo.write("src/mocked.ts", "export const m = 1;\n");
    repo.write(".git/fail", "");
    expect(repo.run()).toEqual({ code: 1, ran: ["mock", "reader"] });
    fs.rmSync(path.join(repo.dir, ".git/fail"));
    expect(repo.run()).toEqual({ code: 0, ran: ["mock", "reader"] });
  });

  test("a failed screen run records the files Jest says passed, and its summary names the others", () => {
    const repo = makeRepo();
    repo.write("src/a.ts", "export const a = 2;\n");
    const failed = "tests/fails.test.tsx";
    expect(repo.run("screen")).toEqual({ code: 1, ran: ["fails", "passes"], failed });
    expect(repo.run("screen")).toEqual({ code: 1, ran: ["fails"], failed });
  });
});

test("an unknown suite is refused", () => {
  expect(makeRepo().run("everything")).toEqual({ code: 2, ran: [] });
});
