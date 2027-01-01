import { beforeAll, describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gitleaksScope, guardsFor, toolBinDir } from "../../scripts/guards";
import { installTools } from "../../scripts/setup-tools";

test("linked worktrees share the clone's tool directory, and it is not inside any worktree", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tools-"));
  const git = (...a: string[]) => execFileSync("git", ["-C", root, ...a], { encoding: "utf8" });
  git("init", "-q");
  git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "x");
  const sibling = path.join(root, "..", `${path.basename(root)}-sibling`);
  git("worktree", "add", "-q", "-b", "sib", sibling);
  expect(toolBinDir(sibling)).toBe(toolBinDir(root));
  expect(toolBinDir(root)).toBe(path.join(fs.realpathSync(root), ".git/tools/bin"));
});

describe("gitleaksScope", () => {
  test("a local full check scans only the commits not yet on origin/main", () => {
    expect(gitleaksScope(false, {}, () => true)).toEqual(["--log-opts=origin/main..HEAD"]);
  });

  test("CI, or a clone without origin/main, scans the whole history", () => {
    expect(gitleaksScope(false, { CI: "true" }, () => true)).toEqual([]);
    expect(gitleaksScope(false, {}, () => false)).toEqual([]);
  });

  test("the pre-commit check scans only what is staged", () => {
    expect(gitleaksScope(true, {}, () => true)).toEqual(["--staged"]);
  });
});

// The real scanner with this repository's config, over one committed line.
describe("gitleaks and the AVD cache name", () => {
  const root = path.resolve(import.meta.dir, "../..");
  const bin = toolBinDir(root);
  const action = ".github/actions/emulator/action.yml";
  // Built from parts, so that this file holds nothing a scan of the history would report.
  const madeUp = ["q7Rk2mZx", "9TfLw4Vb", "N8pYc3Hd"].join("");

  beforeAll(() => installTools(bin), 120_000);

  const leaks = (file: string, value: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gitleaks-"));
    try {
      const git = (...a: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...a]);
      git("init", "-q");
      fs.copyFileSync(path.join(root, ".gitleaks.toml"), path.join(dir, ".gitleaks.toml"));
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), `        key: ${value}\n`);
      git("add", "-A");
      git("commit", "-qm", "x");
      return spawnSync(path.join(bin, "gitleaks"), ["git", "--no-banner", "--redact"], { cwd: dir }).status !== 0;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  const cacheName = (api: number) => `avd-api${api}-x86_64`;

  test.each([34, 36, 361, 370])("passes the cache name of API %d", (api) => {
    expect(leaks(action, cacheName(api))).toBe(false);
  });

  test.each<[string, string, string]>([
    ["another value in the emulator action", action, madeUp],
    ["a secret that starts like a cache name", action, `${cacheName(361)}${madeUp}`],
    ["a secret that ends like a cache name", action, `${madeUp}${cacheName(361)}`],
    ["the cache name's shape in another file", "app.yml", cacheName(361)],
  ])("still reports %s", (_name, file, value) => {
    expect(leaks(file, value)).toBe(true);
  });
});

describe("the guards a run needs", () => {
  const names = (quick: boolean, changed: string[] | null) => guardsFor(quick, changed).map((g) => g.name);
  const all = ["repo-guards", "raw-palette", "ui-primitives", "glossary-words", "gitleaks", "actionlint", "zizmor"];
  // Cheap (actionlint 0.02 s, zizmor 0.7 s) and reading config from several places: never skipped, like the secret and repo guards.
  const never = ["repo-guards", "gitleaks", "actionlint", "zizmor"];
  const plus = (...scans: string[]) => all.filter((n) => never.includes(n) || scans.includes(n));

  // CI passes null: it scans everything.
  test("a run that cannot list the changes, or finds none, runs every guard", () => {
    for (const quick of [true, false]) {
      expect(names(quick, null)).toEqual(all);
      expect(names(quick, [])).toEqual(all);
    }
  });

  // Each scan's inputs: the folders it walks, its allowlist, its own modules, the config it loads and what that loads,
  // and, for a scan that lists files through Git, the ignore files.
  test.each<[string, string[]]>([
    ["app/index.tsx", ["raw-palette", "ui-primitives", "glossary-words"]],
    ["src/components/Card.tsx", ["raw-palette", "ui-primitives", "glossary-words"]],
    ["src/domain/plates.ts", ["glossary-words"]],
    ["tests/home.test.tsx", ["glossary-words"]],
    ["GLOSSARY.md", ["glossary-words"]],
    ["src/theme/raw-palette-allowlist.json", ["raw-palette", "glossary-words"]],
    ["src/theme/ui-primitives-allowlist.json", ["ui-primitives", "glossary-words"]],
    ["src/theme/tokens.json", ["raw-palette", "glossary-words"]],
    ["tailwind.config.js", ["raw-palette"]],
    ["scripts/raw-palette.ts", ["raw-palette"]],
    ["scripts/ui-primitives.ts", ["ui-primitives"]],
    ["scripts/glossary-words.ts", ["glossary-words"]],
    ["scripts/source-files.ts", ["ui-primitives", "glossary-words"]],
    [".gitignore", ["ui-primitives", "glossary-words"]],
    ["app/.gitignore", ["raw-palette", "ui-primitives", "glossary-words"]],
    ["src/.gitignore", ["ui-primitives", "glossary-words"]],
    ["tests/.gitignore", ["ui-primitives", "glossary-words"]],
    ["package.json", ["raw-palette", "ui-primitives", "glossary-words"]],
    ["bun.lock", ["raw-palette", "ui-primitives", "glossary-words"]],
    ["tsconfig.json", ["raw-palette", "ui-primitives", "glossary-words"]],
    ["bunfig.toml", ["raw-palette", "ui-primitives", "glossary-words"]],
    ["scripts/guards.ts", ["raw-palette", "ui-primitives", "glossary-words"]],
    ["docs/x.md", []],
    [".github/workflows/check.yml", []],
    [".github/actions/bun-deps/action.yml", []],
    [".github/actionlint.yaml", []],
    [".github/actionlint.yml", []],
    ["zizmor.yml", []],
    ["zizmor.yaml", []],
    [".shellcheckrc", []],
  ])("a local run with %s changed", (file, scans) => {
    for (const quick of [true, false]) expect(names(quick, [file])).toEqual(plus(...scans));
  });
});

// `bun run guards --quick` as the pre-commit hook and `check:quick` call it, in a fixture whose guards all fail, so the
// report names the ones that ran.
describe("guards --quick takes every change, not only the staged ones", () => {
  const cli = path.resolve(import.meta.dir, "../../scripts/guards.ts");
  const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1" };
  // `CI` too: with it set the CLI scans everything, and these are local runs.
  for (const name of ["CI", "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_PREFIX", "GIT_OBJECT_DIRECTORY"])
    delete (env as Record<string, string | undefined>)[name];
  const scans = ["raw-palette", "ui-primitives", "glossary-words"];

  const fixture = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guards-cli-"));
    const write = (file: string, text: string, mode?: number) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text, { mode });
    };
    const git = (...a: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, env, encoding: "utf8" });
    git("init", "-q", "-b", "main");
    for (const script of ["factory/scripts/repo-guards.ts", ...scans.map((s) => `scripts/${s}.ts`)]) write(script, "process.exit(1);\n");
    for (const tool of ["gitleaks", "actionlint", "zizmor"]) write(`.git/tools/bin/${tool}`, "#!/bin/sh\nexit 1\n", 0o755);
    write("app/index.tsx", "export {};\n");
    write("src/theme/ui-primitives-allowlist.json", "[]");
    write("docs/x.md", "x\n");
    git("add", "-A");
    git("commit", "-qm", "base");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    const stageDoc = () => {
      write("docs/x.md", "more\n");
      git("add", "docs/x.md");
    };
    /** The scans a quick run ran. */
    const ran = () => {
      const r = spawnSync(process.execPath, [cli, "--quick"], { cwd: dir, env, encoding: "utf8" });
      return scans.filter((s) => r.stderr.includes(`✗ ${s} failed`));
    };
    return { dir, write, git, stageDoc, ran, remove: () => fs.rmSync(dir, { recursive: true, force: true }) };
  };
  type Repo = ReturnType<typeof fixture>;

  test.each<[string, (r: Repo) => void, string[]]>([
    ["only a staged doc", () => {}, []],
    ["an unstaged app edit", (r) => r.write("app/index.tsx", "export const a = 1;\n"), scans],
    ["an untracked app file", (r) => r.write("app/new.tsx", "export {};\n"), scans],
    [
      "an unstaged deletion of an allowlist",
      (r) => fs.rmSync(path.join(r.dir, "src/theme/ui-primitives-allowlist.json")),
      ["ui-primitives", "glossary-words"],
    ],
    ["a staged rename out of app/", (r) => r.git("mv", "app/index.tsx", "docs/index.tsx"), scans],
    [
      "an app edit committed on the branch",
      (r) => {
        r.write("app/index.tsx", "export const a = 1;\n");
        r.git("commit", "-qm", "x", "--", "app/index.tsx");
      },
      scans,
    ],
    [
      "an app edit staged and then undone in the working tree",
      (r) => {
        r.write("app/index.tsx", "export const a = 1;\n");
        r.git("add", "app/index.tsx");
        r.write("app/index.tsx", "export {};\n");
      },
      scans,
    ],
    ["an untracked root .gitignore", (r) => r.write(".gitignore", "x\n"), ["ui-primitives", "glossary-words"]],
  ])(
    "a doc staged, with %s",
    (_name, change, expected) => {
      const repo = fixture();
      try {
        repo.stageDoc();
        change(repo);
        expect(repo.ran()).toEqual(expected);
      } finally {
        repo.remove();
      }
    },
    60_000,
  );

  test.each<[string, (r: Repo) => void]>([
    ["no origin/main", (r) => r.git("update-ref", "-d", "refs/remotes/origin/main")],
    [
      "an origin/main that shares no history",
      (r) =>
        r.git("update-ref", "refs/remotes/origin/main", r.git("commit-tree", r.git("rev-parse", "HEAD^{tree}").trim(), "-m", "u").trim()),
    ],
    ["a clone cut off above the merge base", (r) => r.write(".git/shallow", r.git("rev-parse", "HEAD"))],
  ])(
    "with %s, a committed app edit beside a staged doc runs every scan",
    (_name, breakBaseline) => {
      const repo = fixture();
      try {
        repo.write("app/index.tsx", "export const a = 1;\n");
        repo.git("commit", "-qam", "x");
        breakBaseline(repo);
        repo.stageDoc();
        expect(repo.ran()).toEqual(scans);
      } finally {
        repo.remove();
      }
    },
    60_000,
  );

  test("no change at all runs every scan", () => {
    const repo = fixture();
    try {
      expect(repo.ran()).toEqual(scans);
    } finally {
      repo.remove();
    }
  }, 60_000);
});
