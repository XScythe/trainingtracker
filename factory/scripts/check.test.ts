import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import {
  bundleNeeded,
  checkEnv,
  fullChecksFor,
  missingInstall,
  nameStatusPaths,
  queueCommand,
  queueLocks,
  quickChecks,
} from "../../scripts/check";

const cli = path.resolve(__dirname, "../../scripts/check.ts");

const fake = `const fs = require("node:fs");
const name = process.argv[2];
console.log(name + " ran");
if (fs.existsSync("record-args")) fs.writeFileSync("args-" + name, process.argv.slice(3).join(" "));
if (name === "bundle") {
  console.log("summary: android bundle 5,170,488 bytes (1 bundle)");
  console.log("summary: android assets 25,851,881 bytes across 1,747 distinct assets");
}
if (fs.existsSync("fail-" + name)) {
  for (let i = 0; i < 100; i++) console.log("line " + i);
  process.exit(1);
}
`;

const checkNames = ["lint", "typecheck", "knip", "jest", "guards"];
const scripts = Object.fromEntries([
  ...checkNames.map((n) => [n, `bun fake.js ${n}`]),
  ["test:unit", "bun fake.js unit"],
  ["test:coverage", "bun fake.js unit"],
  ["factory:check", "bun fake.js factory"],
  ["factory:changed", "bun fake.js factory"],
  ["format:check", "bun fake.js format"],
  ["check:migrations", "bun fake.js migrations"],
  ["check:expo-deps", "bun fake.js expo-deps"],
  ["check:bundle", "bun fake.js bundle"],
]);

// Without GITHUB_REF: on main's CI it is refs/heads/main, which makes every full run build the bundle.
// Without CI: the runner never caches under CI, so a CI-inherited CI=true would hide the cache the tests below use.
const { GITHUB_REF: _githubRef, CI: _ci, ...inheritedEnv } = process.env;
const isolatedEnv = {
  ...inheritedEnv,
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: "1",
  // Fixture repos share trees across runs; the cache tests below opt back in with their own directory.
  TT_CHECK_NO_CACHE: "1",
  // Never queue behind a real check holding the machine-wide lock.
  TT_CHECK_LOCKED: "1",
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd,
    env: isolatedEnv,
  });

const makeRepo = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-cli-"));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "fixture", private: true, scripts }));
  fs.writeFileSync(path.join(dir, "fake.js"), fake);
  fs.writeFileSync(path.join(dir, "README.md"), "docs\n");
  fs.writeFileSync(path.join(dir, "a.ts"), "export {};\n");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "base");
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  return dir;
};

const runCheck = (dir: string, ...args: string[]) =>
  spawnSync("bun", [cli, ...args], {
    cwd: dir,
    encoding: "utf8",
    env: isolatedEnv,
  });

const checksRun = (result: { stdout: string; stderr: string }) => {
  const last = (result.stdout + result.stderr).trim().split("\n").at(-1) ?? "";
  const timings = last.match(/\(([^()]*)\)$/)?.[1] ?? "";
  return timings.split(", ").map((part) => part.split(" ")[0]);
};

describe("check runner CLI", () => {
  test("full run executes every check and passes quietly", () => {
    const dir = makeRepo();
    const result = runCheck(dir);
    expect(result.status).toBe(0);
    expect(checksRun(result).sort()).toEqual([
      "bundle",
      "expo-deps",
      "factory",
      "format",
      "guards",
      "jest",
      "knip",
      "lint",
      "migrations",
      "typecheck",
      "unit",
    ]);
    expect(result.stdout).toContain("check ok");
    expect(result.stdout).not.toContain("ran");
    expect(result.stdout).toContain("android bundle 5,170,488 bytes");
    expect(result.stdout).toContain("android assets 25,851,881 bytes across 1,747 distinct assets");
  }, 60_000);

  test("quick run skips lint when only docs changed; the factory check decides for itself what to run", () => {
    const dir = makeRepo();
    fs.appendFileSync(path.join(dir, "README.md"), "more\n");
    const result = runCheck(dir, "--quick");
    expect(result.status).toBe(0);
    expect(checksRun(result).sort()).toEqual(["factory", "format", "guards", "jest", "typecheck", "unit"]);
  }, 60_000);

  test("quick run lints changed TypeScript files", () => {
    const dir = makeRepo();
    fs.appendFileSync(path.join(dir, "a.ts"), "export const b = 1;\n");
    expect(checksRun(runCheck(dir, "--quick"))).toContain("lint");
  }, 60_000);

  test("once main moves on, a quick run still scopes Bun's --changed to the merge base", () => {
    const dir = makeRepo();
    const base = git(dir, "rev-parse", "HEAD").toString().trim();
    git(dir, "checkout", "-qb", "feature");
    fs.appendFileSync(path.join(dir, "a.ts"), "export const b = 1;\n");
    git(dir, "commit", "-qam", "feature");
    git(dir, "checkout", "-q", "--detach", base);
    fs.writeFileSync(path.join(dir, "main.ts"), "export {};\n");
    git(dir, "add", "main.ts");
    git(dir, "commit", "-qm", "main moves on");
    git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
    git(dir, "checkout", "-q", "feature");
    fs.writeFileSync(path.join(dir, "record-args"), "");
    expect(runCheck(dir, "--quick").status).toBe(0);
    for (const name of ["lint", "format", "unit"])
      expect([name, fs.readFileSync(path.join(dir, `args-${name}`), "utf8")]).toEqual([name, expect.stringContaining(`--changed=${base}`)]);
  }, 60_000);

  test("quick run runs knip when TypeScript or package.json changed", () => {
    const dir = makeRepo();
    fs.appendFileSync(path.join(dir, "a.ts"), "export const b = 1;\n");
    expect(checksRun(runCheck(dir, "--quick"))).toContain("knip");
  }, 60_000);

  test("a full run skips checks that passed on the same tree, and reruns what failed", () => {
    const dir = makeRepo();
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "check-cache-"));
    const env = { ...isolatedEnv, TT_CHECK_NO_CACHE: "", TT_CHECK_CACHE_DIR: cacheDir };
    const run = () => {
      const r = spawnSync("bun", [cli], { cwd: dir, encoding: "utf8", env });
      return { ...r, last: (r.stdout + r.stderr).trim().split("\n").at(-1) ?? "" };
    };
    // The fake lint fails while `fail-lint` exists; removing it then changes the tree, so a passed check never
    // stands in for a different tree. Two runs of one passing tree are what the cache serves.
    fs.writeFileSync(path.join(dir, "fail-lint"), "");
    const failing = run();
    expect(failing.status).toBe(1);
    expect(run().last).toMatch(/lint \d/); // a failure is never cached
    fs.rmSync(path.join(dir, "fail-lint"));
    expect(run().status).toBe(0);
    const cached = run();
    expect(cached.status).toBe(0);
    expect(cached.last).toContain("lint cached");
    expect(cached.last).toContain("knip cached");
    expect(cached.last).toMatch(/guards \d/); // guards scans commits, so it always runs
    expect(cached.stdout).toContain("android bundle 5,170,488 bytes"); // a cached pass keeps its summary
  }, 120_000);

  test("a full run under CI never reuses a cached pass", () => {
    const dir = makeRepo();
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "check-cache-"));
    const env = { ...isolatedEnv, CI: "true", TT_CHECK_NO_CACHE: "", TT_CHECK_CACHE_DIR: cacheDir };
    const run = () => spawnSync("bun", [cli], { cwd: dir, encoding: "utf8", env });
    expect(run().status).toBe(0);
    const second = run();
    expect(second.status).toBe(0);
    expect((second.stdout + second.stderr).trim().split("\n").at(-1)).not.toContain("cached");
  }, 120_000);

  test("a full run whose changes are all docs skips the bundle", () => {
    const dir = makeRepo();
    fs.appendFileSync(path.join(dir, "README.md"), "more\n");
    expect(checksRun(runCheck(dir))).not.toContain("bundle");
  }, 60_000);

  // The bundle gate must see every path a change touches: a deleted bundle input and the source side of a rename count
  // as much as the files that exist now, in the working tree and in commits since the merge base.
  const allowed = ["factory/a.ts", "docs/a.ts", ".github/a.ts", ".maestro/a.ts", ".claude/a.ts", "notes.md"];
  const commitOnBranch = (dir: string) => {
    git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "change");
  };

  test.each(["worktree", "committed"])(
    "a deleted bundle input beside a docs change builds the bundle (%s)",
    (mode) => {
      const dir = makeRepo();
      fs.rmSync(path.join(dir, "a.ts"));
      fs.appendFileSync(path.join(dir, "README.md"), "more\n");
      if (mode === "committed") commitOnBranch(dir);
      expect(checksRun(runCheck(dir))).toContain("bundle");
    },
    60_000,
  );

  test.each(allowed.flatMap((to) => ["unstaged", "staged", "committed"].map((mode) => [to, mode])))(
    "moving a bundle input to %s builds the bundle (%s)",
    (to, mode) => {
      const dir = makeRepo();
      fs.mkdirSync(path.dirname(path.join(dir, to)), { recursive: true });
      if (mode === "unstaged") fs.renameSync(path.join(dir, "a.ts"), path.join(dir, to));
      else git(dir, "mv", "a.ts", to);
      if (mode === "committed") commitOnBranch(dir);
      expect(checksRun(runCheck(dir))).toContain("bundle");
    },
    60_000,
  );

  test("paths Git would quote (spaces, non-ASCII) are read exactly", () => {
    const dir = makeRepo();
    fs.mkdirSync(path.join(dir, "docs"));
    fs.writeFileSync(path.join(dir, "docs/my nötes.md"), "x\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "docs");
    fs.appendFileSync(path.join(dir, "docs/my nötes.md"), "more\n");
    fs.writeFileSync(path.join(dir, "docs/ünïcode new.md"), "x\n");
    expect(checksRun(runCheck(dir))).not.toContain("bundle");
  }, 60_000);

  test("a bundle input dropped from the index but left on disk builds the bundle", () => {
    const dir = makeRepo();
    git(dir, "rm", "-q", "--cached", "a.ts");
    fs.appendFileSync(path.join(dir, "README.md"), "more\n");
    expect(checksRun(runCheck(dir))).toContain("bundle");
  }, 60_000);

  test("a failing check prints capped output and the re-run command", () => {
    const dir = makeRepo();
    fs.writeFileSync(path.join(dir, "fail-jest"), "");
    const result = runCheck(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("✗ jest failed. Re-run: bun run jest");
    expect(result.stderr).toContain("line 0");
    expect(result.stderr).not.toContain("line 99");
    expect(result.stderr).toContain("more lines hidden");
    expect(result.stderr).toContain("check FAILED (jest)");
  }, 60_000);
});

describe("checkEnv", () => {
  test("drops the variables a git hook sets, so checks cannot write to the real repository", () => {
    const env = checkEnv({
      PATH: "/bin",
      GIT_DIR: "/repo/.git",
      GIT_INDEX_FILE: "/repo/.git/index",
      GIT_AUTHOR_NAME: "a",
    });
    expect(env).toEqual({
      PATH: "/bin",
      GIT_AUTHOR_NAME: "a",
      FORCE_COLOR: "0",
    });
  });
});

describe("queueLocks", () => {
  test("a full check outside CI waits its turn on the machine-wide lock", () => {
    const locks = queueLocks([], { PATH: "/bin" }, true);
    expect(locks).toHaveLength(1);
    expect(locks?.[0]).toEndWith("trainingtracker-check.lock");
  });

  test("quick checks share two slots", () => {
    const locks = queueLocks(["--quick"], {}, true);
    expect(locks?.map((l) => path.basename(l))).toEqual(["trainingtracker-check-quick-1.lock", "trainingtracker-check-quick-2.lock"]);
  });

  test.each([
    ["CI", [], { CI: "true" }, true],
    ["a check already holding a lock", ["--quick"], { TT_CHECK_LOCKED: "1" }, true],
    ["a machine without flock", [], {}, false],
  ])("%s runs straight away", (_name, args, env, hasFlock) => {
    expect(queueLocks(args, env, hasFlock)).toBeNull();
  });

  test("the queued command re-runs this check holding the lock, failing fast with exit 75 when -n finds it busy", () => {
    expect(queueCommand("/tmp/x.lock", ["bun", "scripts/check.ts", "--quick"])).toEqual([
      "flock",
      "-E",
      "75",
      "/tmp/x.lock",
      process.execPath,
      "scripts/check.ts",
      "--quick",
    ]);
  });
});

describe("fullChecksFor jest", () => {
  const jest = (env: Record<string, string>) =>
    fullChecksFor(["app/_layout.tsx"], env)
      .find((c) => c.name === "jest")
      ?.command.join(" ");
  test("CI runs every screen test with coverage", () => {
    expect(jest({ CI: "true" })).toBe("bun run jest --coverage");
  });
  test("a local full check runs only the screen tests the changes reach", () => {
    expect(jest({})).toBe("bun run jest --changedSince=origin/main --passWithNoTests");
  });

  const affected = "bun run jest --changedSince=origin/main --passWithNoTests";
  const selected = (files: string[] | null) =>
    fullChecksFor(files, {})
      .find((c) => c.name === "jest")
      ?.command.join(" ");
  const repo = path.resolve(__dirname, "../..");
  const tracked = (...globs: string[]) =>
    execFileSync("git", ["ls-files", ...globs], { cwd: repo, encoding: "utf8" })
      .split("\n")
      .filter(Boolean);

  test("every migration the screen tests read at runtime runs them all, without coverage", () => {
    const migrations = tracked("drizzle/*.sql", "drizzle/meta/_journal.json");
    expect(migrations.length).toBeGreaterThan(1);
    for (const file of migrations) expect([file, selected([file])]).toEqual([file, "bun run jest"]);
  });

  test("inputs every screen test shares, outside Jest's import graph, run them all", () => {
    const shared = [
      "jest.config.js",
      "babel.config.js",
      "tests/support/shared-cache-transformer.js",
      "tsconfig.json",
      "package.json",
      "bun.lock",
    ];
    for (const file of shared) expect([file, selected([file])]).toEqual([file, "bun run jest"]);
  });

  test("anything else Jest's graph cannot answer for runs them all too", () => {
    const others = [
      // Config and data nobody listed.
      "metro.config.js",
      "tailwind.config.js",
      "global.css",
      "app.json",
      "drizzle/migrations.js",
      // A migration not committed yet, and a folder nobody has made yet.
      "drizzle/9999_next.sql",
      "patches/react-native.patch",
      // A deleted or renamed-away module: Jest finds no importers for a file that is gone.
      "src/components/Removed.tsx",
    ];
    for (const file of others) expect([file, selected([file])]).toEqual([file, "bun run jest"]);
    expect(selected(["app/_layout.tsx", "drizzle/0000_long_stryfe.sql"])).toBe("bun run jest");
    expect(selected(null)).toBe("bun run jest");
  });

  test("source files that exist, and files no screen test reads, keep the affected-only run", () => {
    expect(selected(["app/_layout.tsx", "src/data/api.ts", "tests/train.test.tsx", "tests/support/keyboard.tsx"])).toBe(affected);
    expect(selected(["docs/adr/x.md", "factory/scripts/lib.ts", ".github/workflows/check.yml", "README.md"])).toBe(affected);
  });
});

describe("bundleNeeded", () => {
  const pr = { GITHUB_REF: "refs/pull/1/merge" };
  test("factory, docs, workflow and Maestro changes skip the bundle", () => {
    expect(bundleNeeded(["factory/scripts/lib.ts", "docs/adr/0001-x.md", ".github/workflows/check.yml", ".maestro/home.yaml"], pr)).toBe(
      false,
    );
  });
  test("any app, source, script or dependency change builds it", () => {
    for (const file of ["app/_layout.tsx", "src/domain/units.ts", "package.json", "bun.lock", "scripts/check-bundle.ts", "metro.config.js"])
      expect(bundleNeeded(["docs/x.md", file], pr)).toBe(true);
  });
  test("no detected changes, or main in CI, builds it", () => {
    expect(bundleNeeded([], pr)).toBe(true);
    expect(bundleNeeded(["docs/x.md"], { GITHUB_REF: "refs/heads/main" })).toBe(true);
  });
});

// The full check keys its passes on a snapshot of the working tree, which must not outlive the check as Git objects.
describe("what a check writes to Git's object store", () => {
  test.each([[[]], [["--quick"]]])(
    "check.ts %j leaves no working-tree blob behind",
    (args) => {
      const dir = makeRepo();
      const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "check-cache-"));
      const env = { ...isolatedEnv, TT_CHECK_NO_CACHE: "", TT_CHECK_CACHE_DIR: cacheDir };
      const texts = ["untracked export\n", "unstaged edit\n", "nested untracked\n"] as const;
      fs.writeFileSync(path.join(dir, "export.csv"), texts[0]);
      fs.writeFileSync(path.join(dir, "README.md"), texts[1]);
      fs.mkdirSync(path.join(dir, "private"));
      fs.writeFileSync(path.join(dir, "private/export.json"), texts[2]);
      const stored = () =>
        texts.filter((input) => {
          const id = execFileSync("git", ["hash-object", "--stdin"], { cwd: dir, env: isolatedEnv, input, encoding: "utf8" }).trim();
          return spawnSync("git", ["cat-file", "-e", id], { cwd: dir, env: isolatedEnv }).status === 0;
        });
      expect(stored()).toEqual([]);
      expect(spawnSync("bun", [cli, ...args], { cwd: dir, encoding: "utf8", env }).status).toBe(0);
      expect(stored()).toEqual([]);
    },
    60_000,
  );
});

describe("a local check with no merge base with origin/main", () => {
  const baselines: [string, (dir: string) => void][] = [
    ["no origin/main", (dir) => git(dir, "update-ref", "-d", "refs/remotes/origin/main")],
    [
      "an origin/main that shares no history",
      (dir) => {
        const tree = git(dir, "rev-parse", "HEAD^{tree}").toString().trim();
        git(dir, "update-ref", "refs/remotes/origin/main", git(dir, "commit-tree", tree, "-m", "unrelated").toString().trim());
      },
    ],
  ];
  /** A branch whose commit changes a bundle input, with only a doc edited since. */
  const committed = (breakBaseline: (dir: string) => void) => {
    const dir = makeRepo();
    git(dir, "checkout", "-q", "-b", "feature");
    fs.appendFileSync(path.join(dir, "a.ts"), "export const b = 1;\n");
    git(dir, "commit", "-qam", "app change");
    breakBaseline(dir);
    fs.appendFileSync(path.join(dir, "README.md"), "more\n");
    return dir;
  };

  test.each(baselines)(
    "%s: a quick run lints and runs knip over everything",
    (_name, breakBaseline) => {
      const ran = checksRun(runCheck(committed(breakBaseline), "--quick"));
      expect(ran.sort()).toEqual(["factory", "format", "guards", "jest", "knip", "lint", "typecheck", "unit"]);
    },
    60_000,
  );

  test.each(baselines)(
    "%s: a full run leaves no check out",
    (_name, breakBaseline) => {
      const ran = checksRun(runCheck(committed(breakBaseline)));
      for (const name of ["bundle", "knip", "migrations", "expo-deps"]) expect(ran).toContain(name);
    },
    60_000,
  );

  test("an unknown change set runs every test and formats every file", () => {
    expect(quickChecks(null).map((c) => c.command.join(" "))).toEqual([
      "bun run lint",
      "bun run typecheck",
      "bun run format:check",
      "bun run test:unit",
      "bun run jest",
      "bun run guards --quick",
      "bun run knip",
      "bun run factory:changed",
    ]);
  });
});

describe("nameStatusPaths", () => {
  test("keeps deleted paths and both sides of renames and copies", () => {
    expect(
      nameStatusPaths([
        "M",
        "README.md",
        "D",
        "app/x.tsx",
        "R087",
        "src/a.ts",
        "docs/a.ts",
        "C100",
        "src/b.ts",
        "factory/b.ts",
        "A",
        "n.md",
      ]),
    ).toEqual(["README.md", "app/x.tsx", "src/a.ts", "docs/a.ts", "src/b.ts", "factory/b.ts", "n.md"]);
  });
});

describe("missingInstall", () => {
  const dir = (pkg: object, installed: boolean) => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "check-install-"));
    fs.writeFileSync(path.join(d, "package.json"), JSON.stringify(pkg));
    if (installed) fs.mkdirSync(path.join(d, "node_modules"));
    return d;
  };
  test("a repo with dependencies and no node_modules is told to run bun install", () => {
    expect(missingInstall(dir({ devDependencies: { x: "1" } }, false))).toContain("bun install");
  });
  test("an installed repo, or one with no dependencies, passes", () => {
    expect(missingInstall(dir({ dependencies: { x: "1" } }, true))).toBeNull();
    expect(missingInstall(dir({ scripts: {} }, false))).toBeNull();
  });
});

describe("a local full check runs each check as far as the changes reach it", () => {
  const plan = (files: string[] | null, env: Record<string, string> = {}) =>
    Object.fromEntries(fullChecksFor(files, env).map((c) => [c.name, c.command.join(" ")]));
  const everything = ["lint", "typecheck", "knip", "format", "unit", "jest", "factory", "migrations", "expo-deps", "bundle", "guards"];

  test("CI and an unknown change set run every check in full", () => {
    expect(Object.keys(plan(["app/_layout.tsx"], { CI: "true" }))).toEqual(everything);
    expect(plan(["app/_layout.tsx"], { CI: "true" }).unit).toBe("bun run test:coverage");
    expect(Object.keys(plan(null))).toEqual(everything);
    expect(plan(null).factory).toBe("bun run factory:changed --all");
  });

  test("an app change runs no migration or dependency check, and only the unit and factory tests it reaches", () => {
    const p = plan(["app/_layout.tsx", "src/components/ui/Button.tsx", "tests/train.test.tsx"]);
    expect(Object.keys(p)).toEqual(["lint", "typecheck", "knip", "format", "unit", "jest", "factory", "bundle", "guards"]);
    expect(p.unit).toBe("bun run test:unit --changed=origin/main --pass-with-no-tests");
  });

  // Bun's `--changed=<ref>` diffs against the ref itself, so `origin/main` would also take in what main changed since the
  // branch left it. Every Bun `--changed` a scoped check passes is the merge base it is given.
  test("scoped lint, format and unit tests compare with the merge base", () => {
    const base = "0123abcd";
    const files = ["src/components/ui/Button.tsx"];
    const quick = Object.fromEntries(quickChecks(files, base).map((c) => [c.name, c.command.join(" ")]));
    expect(quick.lint).toBe(`bun run lint --changed=${base}`);
    expect(quick.format).toBe(`bun run format:check --changed=${base}`);
    expect(quick.unit).toBe(`bun run test:unit --changed=${base} --pass-with-no-tests`);
    expect(
      fullChecksFor(files, {}, base)
        .find((c) => c.name === "unit")
        ?.command.join(" "),
    ).toBe(`bun run test:unit --changed=${base} --pass-with-no-tests`);
    const changed = [...quickChecks(files, base), ...fullChecksFor(files, {}, base)].flatMap((c) =>
      c.command.filter((a) => a.startsWith("--changed=")),
    );
    expect(new Set(changed)).toEqual(new Set([`--changed=${base}`]));
  });

  test("a change under a coverage gate runs every unit test with coverage", () => {
    for (const file of ["src/domain/plates.ts", "src/data/api.ts"]) expect(plan([file]).unit).toBe("bun run test:coverage");
  });

  test("a local full check leaves it to the factory runner which factory tests the branch reaches", () => {
    for (const file of ["app/index.tsx", "factory/scripts/lib.ts", "factory/workflows/trainingtracker-factory.ts", "knip.jsonc"])
      expect([file, plan([file]).factory]).toEqual([file, "bun run factory:changed"]);
  });

  test("CI runs every full check: what one job of check.yml skips, another runs", () => {
    type Job = { steps: { run?: string; env?: Record<string, string> }[] };
    const file = path.resolve(__dirname, "../../.github/workflows/check.yml");
    const { jobs } = Bun.YAML.parse(fs.readFileSync(file, "utf8")) as { jobs: Record<string, Job> };
    const steps = Object.values(jobs).flatMap((job) => job.steps);
    const ran = steps.flatMap(({ run, env }) =>
      run === "bun run check"
        ? fullChecksFor(null, { CI: "true", ...env }).map((c) => c.command.join(" "))
        : (run?.replace(" --maxWorkers=4", "") ?? []),
    );
    const every = fullChecksFor(null, { CI: "true" }).map((c) => c.command.join(" "));
    expect(ran.sort()).toEqual(every.sort());
  });

  // Tests that start processes took over bun's 5 s default on a loaded CI runner and failed an unrelated PR (#148).
  test("every way a check runs factory tests gives each test more than bun's 5 s default", () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    const changes = [null, ["package.json"], ["factory/workflows/trainingtracker-factory.ts"], ["factory/scripts/status.test.ts"]];
    const commands = changes.flatMap((files) => [
      ...fullChecksFor(files, { CI: "true" }),
      ...fullChecksFor(files, {}),
      ...quickChecks(files ?? ["factory/factory.json"]),
    ]);
    const run = new Set(commands.filter((c) => c.name === "factory").map((c) => c.command.join(" ")));
    expect([...run].sort()).toEqual(["bun run factory:changed", "bun run factory:changed --all", "bun run factory:check"]);
    expect(pkg.scripts["factory:check"]).toMatch(/^bun test (?:--\S+ )*--timeout 60000 \.\/factory\/scripts /);
    expect(pkg.scripts["factory:changed"]).toBe("bun scripts/factory-tests.ts");
  });

  test("migrations and Expo's dependency check run only when their inputs change", () => {
    expect(plan(["drizzle/0001_x.sql"]).migrations).toBe("bun run check:migrations");
    expect(plan(["src/data/schema.ts"]).migrations).toBe("bun run check:migrations");
    expect(plan(["bun.lock"])["expo-deps"]).toBe("bun run check:expo-deps");
    expect(plan(["app.json"])["expo-deps"]).toBe("bun run check:expo-deps");
    expect(Object.keys(plan(["docs/adr/x.md"]))).toEqual(["lint", "typecheck", "format", "unit", "jest", "factory", "guards"]);
  });
});
