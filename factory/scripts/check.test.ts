import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import {
  bundleNeeded,
  checkEnv,
  fullChecksFor,
  inPlace,
  mainBase,
  missingInstall,
  nameStatusPaths,
  quickChecks,
  touchedPaths,
} from "../../scripts/check";

const cli = path.resolve(__dirname, "../../scripts/check.ts");

// Shell, not Bun: a run starts one of these for every check.
const fake = `name=$1; shift
echo "$name ran"
if [ -e record-args ]; then echo "$@" > "args-$name"; fi
if [ "$name" = bundle ]; then
  echo "summary: android bundle 5,170,488 bytes (1 bundle)"
  echo "summary: android assets 25,851,881 bytes across 1,747 distinct assets"
fi
if [ -e "fail-$name" ]; then
  i=0; while [ $i -lt 100 ]; do echo "line $i"; i=$((i+1)); done
  exit 1
fi
`;

// The name each script is faked under; `test:reached` is given its suite's, unit or screen.
const scripts = Object.fromEntries([
  ...["lint", "typecheck", "knip", "jest", "guards", "format"].map((n) => [n, `sh fake.sh ${n}`]),
  ["test:reached", "sh fake.sh"],
  ["test:coverage", "sh fake.sh unit"],
  ["factory:check", "sh fake.sh factory"],
  ["factory:changed", "sh fake.sh factory"],
  ["format:check", "sh fake.sh format"],
  ["check:migrations", "sh fake.sh migrations"],
  ["check:expo-deps", "sh fake.sh expo-deps"],
  ["check:bundle", "sh fake.sh bundle"],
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
  // Never wait for a real check's place on this machine.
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
  fs.writeFileSync(path.join(dir, "fake.sh"), fake);
  fs.writeFileSync(path.join(dir, "README.md"), "docs\n");
  fs.writeFileSync(path.join(dir, "a.ts"), "export {};\n");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "base");
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  return dir;
};

const runWith = (env: Record<string, string>, dir: string, ...args: string[]) =>
  spawnSync("bun", [cli, ...args], { cwd: dir, encoding: "utf8", env: { ...isolatedEnv, ...env } });
const runCheck = (dir: string, ...args: string[]) => runWith({}, dir, ...args);
/** An environment whose passes are kept, in a folder of their own. */
const caching = () => ({ TT_CHECK_NO_CACHE: "", TT_CHECK_CACHE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "check-cache-")) });
const lastLine = (r: { stdout: string; stderr: string }) => (r.stdout + r.stderr).trim().split("\n").at(-1) ?? "";

const checksRun = (result: { stdout: string; stderr: string }) => {
  const last = (result.stdout + result.stderr).trim().split("\n").at(-1) ?? "";
  const timings = last.match(/\(([^()]*)\)$/)?.[1] ?? "";
  return timings.split(", ").map((part) => part.split(" ")[0]);
};

describe("check runner CLI", () => {
  test("CI executes every check and passes quietly", () => {
    const result = runWith({ CI: "true" }, makeRepo());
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

  test("quick run skips lint and knip when only docs changed; each kind of test decides for itself which files to run", () => {
    const dir = makeRepo();
    fs.appendFileSync(path.join(dir, "README.md"), "more\n");
    const result = runCheck(dir, "--quick");
    expect(result.status).toBe(0);
    expect(checksRun(result).sort()).toEqual(["factory", "format", "guards", "jest", "typecheck", "unit"]);
  }, 60_000);

  test("once main moves on, a quick run of changed TypeScript still scopes Bun's --changed to the merge base", () => {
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
    const result = runCheck(dir, "--quick");
    expect(result.status).toBe(0);
    expect(checksRun(result)).toContain("knip");
    for (const name of ["lint", "format"])
      expect([name, fs.readFileSync(path.join(dir, `args-${name}`), "utf8")]).toEqual([name, expect.stringContaining(`--changed=${base}`)]);
  }, 60_000);

  test("a local run holds the tests back while a cheap check fails, and skips each check that passed on the same tree", () => {
    const dir = makeRepo();
    const env = caching();
    fs.appendFileSync(path.join(dir, "a.ts"), "export const b = 1;\n");
    fs.writeFileSync(path.join(dir, "fail-lint"), "");
    const failing = runWith(env, dir);
    expect(failing.status).toBe(1);
    expect(failing.stderr).toContain("Not run until those pass: unit, jest, factory");
    expect(checksRun(failing).sort()).toEqual(["format", "guards", "knip", "lint", "typecheck"]);
    const again = lastLine(runWith(env, dir));
    expect(again).toMatch(/lint \d/); // a failure is never kept
    expect(again).toContain("knip cached");
    // Removing the file changes the tree, so nothing that passed stands in for the new one.
    fs.rmSync(path.join(dir, "fail-lint"));
    const quick = runWith(env, dir, "--quick");
    expect(quick.status).toBe(0);
    expect(lastLine(quick)).toMatch(/knip \d/);
    // The push after it: what the quick run did in full is not done again; its lint was scoped, and guards scans commits.
    const push = lastLine(runWith(env, dir));
    for (const kept of ["typecheck cached", "knip cached"]) expect(push).toContain(kept);
    for (const rerun of [/lint \d/, /guards \d/]) expect(push).toMatch(rerun);
    expect(lastLine(runWith(env, dir))).toContain("lint cached");
  }, 120_000);

  test("a full run under CI never reuses a pass", () => {
    const dir = makeRepo();
    const env = { ...caching(), CI: "true" };
    expect(runWith(env, dir).status).toBe(0);
    const second = runWith(env, dir);
    expect(second.status).toBe(0);
    expect(lastLine(second)).not.toContain("cached");
  }, 120_000);

  test("CI skips the bundle for a PR of docs alone, and builds it when an input was deleted beside them", () => {
    const dir = makeRepo();
    fs.appendFileSync(path.join(dir, "README.md"), "more\n");
    expect(checksRun(runWith({ CI: "true" }, dir))).not.toContain("bundle");
    fs.rmSync(path.join(dir, "a.ts"));
    expect(checksRun(runWith({ CI: "true" }, dir))).toContain("bundle");
  }, 60_000);

  test("a failing check prints capped output and the re-run command", () => {
    const dir = makeRepo();
    fs.writeFileSync(path.join(dir, "fail-screen"), "");
    const result = runCheck(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("✗ jest failed. Re-run: bun run test:reached screen");
    expect(result.stderr).toContain("line 0");
    expect(result.stderr).not.toContain("line 99");
    expect(result.stderr).toContain("more lines hidden");
    expect(result.stderr).toContain("check FAILED (jest)");
  }, 60_000);
});

// Which checks run turns on every path a change touches: a deleted input and the source side of a rename count as much as
// the files that exist now, in the working tree and in commits since the merge base.
describe("touchedPaths", () => {
  const touched = (dir: string) => touchedPaths(mainBase(dir), dir)?.toSorted();

  test.each(["worktree", "committed"])("holds a deleted file beside a docs change (%s)", (mode) => {
    const dir = makeRepo();
    fs.rmSync(path.join(dir, "a.ts"));
    fs.appendFileSync(path.join(dir, "README.md"), "more\n");
    if (mode === "committed") git(dir, "commit", "-qam", "change");
    expect(touched(dir)).toEqual(["README.md", "a.ts"]);
  });

  const folders = ["factory/a.ts", "docs/a.ts", ".github/a.ts", ".maestro/a.ts", ".claude/a.ts", "notes.md"];
  test.each(folders.flatMap((to) => ["unstaged", "staged", "committed"].map((mode) => [to, mode] as const)))(
    "holds both sides of a move to %s (%s)",
    (to, mode) => {
      const dir = makeRepo();
      fs.mkdirSync(path.dirname(path.join(dir, to)), { recursive: true });
      if (mode === "unstaged") fs.renameSync(path.join(dir, "a.ts"), path.join(dir, to));
      else git(dir, "mv", "a.ts", to);
      if (mode === "committed") git(dir, "commit", "-qm", "change");
      expect(touched(dir)).toEqual(["a.ts", to].toSorted());
    },
  );

  test("reads paths Git would quote (spaces, non-ASCII) exactly", () => {
    const dir = makeRepo();
    fs.mkdirSync(path.join(dir, "docs"));
    fs.writeFileSync(path.join(dir, "docs/my nötes.md"), "x\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "docs");
    fs.writeFileSync(path.join(dir, "docs/ünïcode new.md"), "x\n");
    expect(touched(dir)).toEqual(["docs/my nötes.md", "docs/ünïcode new.md"]);
  });

  test("holds a file dropped from the index but left on disk", () => {
    const dir = makeRepo();
    git(dir, "rm", "-q", "--cached", "a.ts");
    expect(touched(dir)).toEqual(["a.ts"]);
  });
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

describe("inPlace", () => {
  const locks = () => ({ places: 2, dir: fs.mkdtempSync(path.join(os.tmpdir(), "check-places-")) });
  /** Runs `count` steps at once and returns the most that were under way together. */
  const most = async (count: number, env: Record<string, string>, options = locks()) => {
    let now = 0;
    let peak = 0;
    const step = async () => {
      peak = Math.max(peak, ++now);
      await Bun.sleep(300);
      now--;
    };
    await Promise.all(Array.from({ length: count }, () => inPlace(step, env, options)));
    return peak;
  };

  test("no more steps run at once than the machine has places, and each gets its turn", async () => {
    expect(await most(4, {})).toBe(2);
  }, 30_000);

  test.each([
    ["CI", { CI: "true" }],
    ["a check told not to wait", { TT_CHECK_LOCKED: "1" }],
  ])("%s waits for nobody", async (_name, env) => {
    expect(await most(4, env)).toBe(4);
  });

  test("a step that throws gives its place back", async () => {
    const options = { ...locks(), places: 1 };
    await expect(inPlace(() => Promise.reject(new Error("broke")), {}, options)).rejects.toThrow("broke");
    expect(await inPlace(async () => "ran", {}, options)).toBe("ran");
  }, 30_000);

  test("a check that is killed gives its place back", async () => {
    const options = { ...locks(), places: 1 };
    const held = `import { inPlace } from ${JSON.stringify(cli)}; await inPlace(async () => { console.log("in"); await Bun.sleep(60_000); }, {}, ${JSON.stringify(options)});`;
    const other = Bun.spawn([process.execPath, "-e", held], { stdout: "pipe", env: isolatedEnv });
    await other.stdout.getReader().read();
    other.kill("SIGKILL");
    await other.exited;
    expect(await inPlace(async () => "ran", {}, options)).toBe("ran");
  }, 30_000);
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
      expect(runWith(caching(), dir, ...args).status).toBe(0);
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
      for (const name of ["knip", "migrations", "expo-deps"]) expect(ran).toContain(name);
    },
    60_000,
  );

  test("an unknown change set runs every test and formats every file", () => {
    expect(quickChecks(null).map((c) => c.command.join(" "))).toEqual([
      "bun run lint",
      "bun run typecheck",
      "bun run format:check",
      "bun run guards --quick",
      "bun run knip",
      "bun run test:reached unit --all",
      "bun run test:reached screen --all",
      "bun run factory:changed --all",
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

  test("CI runs every check in full; an unknown change set runs all but the bundle, which is CI's", () => {
    const ci = plan(["app/_layout.tsx"], { CI: "true" });
    expect(Object.keys(ci)).toEqual(everything);
    expect(ci.unit).toBe("bun run test:coverage");
    expect(ci.jest).toBe("bun run jest --coverage");
    const unknown = plan(null);
    expect(Object.keys(unknown)).toEqual(everything.filter((name) => name !== "bundle"));
    expect([unknown.unit, unknown.jest, unknown.factory]).toEqual([
      "bun run test:reached unit --all",
      "bun run test:reached screen --all",
      "bun run factory:changed --all",
    ]);
  });

  test("an app change runs no migration or dependency check, and only the tests it reaches", () => {
    const p = plan(["app/_layout.tsx", "src/domain/plates.ts", "tests/train.test.tsx"]);
    expect(Object.keys(p)).toEqual(["lint", "typecheck", "knip", "format", "unit", "jest", "factory", "guards"]);
    expect([p.unit, p.jest]).toEqual(["bun run test:reached unit", "bun run test:reached screen"]);
  });

  // Bun's `--changed=<ref>` diffs against the ref itself, so `origin/main` would also take in what main changed since the
  // branch left it. Every Bun `--changed` a scoped check passes is the merge base it is given.
  test("a quick check lints and formats what differs from the merge base", () => {
    const base = "0123abcd";
    const quick = Object.fromEntries(quickChecks(["src/components/ui/Button.tsx"], base).map((c) => [c.name, c.command.join(" ")]));
    expect(quick.lint).toBe(`bun run lint --changed=${base}`);
    expect(quick.format).toBe(`bun run format --changed=${base}`);
  });

  test("a local full check leaves it to the factory runner which factory tests the branch reaches", () => {
    for (const file of ["app/index.tsx", "factory/scripts/lib.ts", "factory/scripts/status.ts", "knip.jsonc"])
      expect([file, plan([file]).factory]).toEqual([file, "bun run factory:changed"]);
  });

  test("CI runs every full check: what one job of check.yml skips, another runs", () => {
    type Job = { if?: string; steps: { run?: string; env?: Record<string, string> }[] };
    const file = path.resolve(__dirname, "../../.github/workflows/check.yml");
    const { jobs } = Bun.YAML.parse(fs.readFileSync(file, "utf8")) as { jobs: Record<string, Job> };
    // A job that runs only after a failure reports it; it checks nothing.
    const checking = Object.values(jobs).filter((job) => !job.if?.includes("failure()"));
    const steps = checking.flatMap((job) => job.steps);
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
    const changes = [null, ["package.json"], ["factory/scripts/lib.ts"], ["factory/scripts/status.test.ts"]];
    const commands = changes.flatMap((files) => [
      ...fullChecksFor(files, { CI: "true" }),
      ...fullChecksFor(files, {}),
      ...quickChecks(files ?? ["factory/scripts/lib.ts"]),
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
