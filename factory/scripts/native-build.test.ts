import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { dependenciesChanged, nativeConfigFiles, pushedRevisions } from "../../scripts/native-build";

describe("native build trigger", () => {
  test("flags native config files only", () => {
    expect(nativeConfigFiles(["app.json", "android/build.gradle", "plugins/x.js", "src/a.ts", "README.md"])).toEqual([
      "app.json",
      "android/build.gradle",
      "plugins/x.js",
    ]);
    expect(nativeConfigFiles(["src/a.ts"])).toEqual([]);
  });

  test("package.json counts only when dependencies change", () => {
    const a = JSON.stringify({ scripts: { x: "1" }, dependencies: { a: "1" } });
    expect(dependenciesChanged(a, JSON.stringify({ scripts: { x: "2" }, dependencies: { a: "1" } }))).toBe(false);
    expect(dependenciesChanged(a, JSON.stringify({ dependencies: { a: "2" } }))).toBe(true);
  });
});

const cli = path.resolve(__dirname, "../../scripts/native-build.ts");
// Hooks export GIT_DIR and friends; fixtures must not inherit them or they would act on the real repo.
const isolatedEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: "1",
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, env: isolatedEnv, encoding: "utf8" }).trim();

const pkg = (deps: Record<string, string>) =>
  JSON.stringify({ name: "fixture", scripts: { android: "expo start --android" }, dependencies: deps }, null, 2);

const makeRepo = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "native-cli-"));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "native-bin-"));
  fs.writeFileSync(
    path.join(bin, "bun"),
    '#!/bin/sh\nif [ "$1" = install ]; then mkdir -p node_modules && cp bun.lock node_modules/locked.txt; echo install >> $FAKE_LOG; exit 0; fi\necho "prebuild sees $(cat node_modules/locked.txt)" >> $FAKE_LOG\nsed -i "s/expo start --android/expo run:android/" package.json\nmkdir -p android\nprintf "#!/bin/sh\\necho gradle >> $FAKE_LOG\\nexit ${FAKE_GRADLE_EXIT:-0}\\n" > android/gradlew\nchmod +x android/gradlew\n',
    { mode: 0o755 },
  );
  fs.mkdirSync(path.join(dir, "plugins"));
  fs.writeFileSync(path.join(dir, "plugins/p.js"), "module.exports = 1;\n");
  fs.writeFileSync(path.join(dir, "app.json"), '{"expo":{"version":"1"}}\n');
  fs.writeFileSync(path.join(dir, "package.json"), pkg({ a: "1", b: "2" }));
  fs.writeFileSync(path.join(dir, "README.md"), "x\n");
  fs.writeFileSync(path.join(dir, "bun.lock"), "native-module@1.0.0\n");
  fs.writeFileSync(path.join(dir, ".gitignore"), "android/\ngradle.log\nnode_modules/\n");
  fs.mkdirSync(path.join(dir, "node_modules"));
  fs.writeFileSync(path.join(dir, "node_modules/locked.txt"), "native-module@1.0.0\n");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "base");
  return { dir, bin };
};

const commit = (repo: { dir: string }, change: () => void) => {
  git(repo.dir, "branch", "-f", "base", "HEAD");
  change();
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-qm", "change");
};

const decide = (repo: { dir: string; bin: string }, env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [cli, "--base", "base", "--head", "HEAD"], {
    cwd: repo.dir,
    encoding: "utf8",
    env: { ...isolatedEnv, FAKE_LOG: path.join(repo.dir, "gradle.log"), ...env, PATH: `${repo.bin}:${process.env.PATH}` },
  });

const tracked = (dir: string) => git(dir, "status", "--porcelain=v1", "--untracked-files=no");

describe("native build CLI", () => {
  test("skips when only non-native files changed in the pushed commit", () => {
    const repo = makeRepo();
    commit(repo, () => fs.writeFileSync(path.join(repo.dir, "README.md"), "y\n"));
    const result = decide(repo);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("native build skipped");
    expect(fs.existsSync(path.join(repo.dir, "gradle.log"))).toBe(false);
  });

  test.each([
    ["app config edit", (d: string) => fs.writeFileSync(path.join(d, "app.json"), '{"expo":{"version":"2"}}\n')],
    ["plugin removal", (d: string) => fs.rmSync(path.join(d, "plugins/p.js"))],
    ["plugin add", (d: string) => fs.writeFileSync(path.join(d, "plugins/q.js"), "1\n")],
    ["app config removal", (d: string) => fs.rmSync(path.join(d, "app.json"))],
    ["app.config.js add", (d: string) => fs.writeFileSync(path.join(d, "app.config.js"), "module.exports = {};\n")],
    ["dependency added", (d: string) => fs.writeFileSync(path.join(d, "package.json"), pkg({ a: "1", b: "2", c: "3" }))],
    ["dependency version", (d: string) => fs.writeFileSync(path.join(d, "package.json"), pkg({ a: "1", b: "3" }))],
  ])("builds for %s", (_name, change) => {
    const repo = makeRepo();
    commit(repo, () => change(repo.dir));
    const result = decide(repo);
    expect(result.stdout).toContain("running Gradle release build");
    expect(result.status).toBe(0);
    expect(fs.readFileSync(path.join(repo.dir, "gradle.log"), "utf8")).toContain("gradle");
  });

  test("reordered identical dependencies do not build", () => {
    const repo = makeRepo();
    commit(repo, () => fs.writeFileSync(path.join(repo.dir, "package.json"), pkg({ b: "2", a: "1" })));
    expect(decide(repo).stdout).toContain("native build skipped");
  });

  test("an unstaged app config edit does not build an unchanged commit", () => {
    const repo = makeRepo();
    commit(repo, () => fs.writeFileSync(path.join(repo.dir, "README.md"), "y\n"));
    fs.writeFileSync(path.join(repo.dir, "app.json"), '{"expo":{"version":"9"}}\n');
    const result = decide(repo);
    expect(result.stdout).toContain("native build skipped");
    expect(fs.existsSync(path.join(repo.dir, "gradle.log"))).toBe(false);
  });

  test("the build leaves tracked files untouched on success and failure", () => {
    for (const exit of ["0", "1"]) {
      const repo = makeRepo();
      commit(repo, () => fs.writeFileSync(path.join(repo.dir, "app.json"), '{"expo":{"version":"2"}}\n'));
      const result = decide(repo, { FAKE_GRADLE_EXIT: exit });
      expect(result.status).toBe(Number(exit));
      expect(tracked(repo.dir)).toBe("");
      expect(fs.readFileSync(path.join(repo.dir, "package.json"), "utf8")).toContain("expo start --android");
      expect(fs.existsSync(path.join(repo.dir, "android"))).toBe(false);
      expect(git(repo.dir, "worktree", "list").split("\n")).toHaveLength(1);
    }
  });
});

const bump = (d: string) => {
  fs.writeFileSync(path.join(d, "package.json"), pkg({ a: "1", b: "3" }));
  fs.writeFileSync(path.join(d, "bun.lock"), "native-module@2.0.0\n");
};

describe("dependencies of the built revision", () => {
  test("a revision whose lockfile differs is built with its own dependencies", () => {
    const repo = makeRepo();
    commit(repo, () => bump(repo.dir));
    git(repo.dir, "checkout", "base", "--", "package.json", "bun.lock");
    const result = decide(repo);
    expect(result.status).toBe(0);
    const log = fs.readFileSync(path.join(repo.dir, "gradle.log"), "utf8");
    expect(log).toContain("prebuild sees native-module@2.0.0");
    expect(log).not.toContain("native-module@1.0.0");
    expect(fs.readFileSync(path.join(repo.dir, "node_modules/locked.txt"), "utf8")).toBe("native-module@1.0.0\n");
  });

  test("a revision whose files match the checkout is still built from a fresh install, not a stale node_modules", () => {
    const repo = makeRepo();
    bump(repo.dir);
    git(repo.dir, "add", "-A");
    git(repo.dir, "commit", "-qm", "bump native module");
    // node_modules still holds the previous install although package.json and bun.lock match HEAD.
    expect(fs.readFileSync(path.join(repo.dir, "node_modules/locked.txt"), "utf8")).toBe("native-module@1.0.0\n");
    commit(repo, () => fs.writeFileSync(path.join(repo.dir, "app.json"), '{"expo":{"version":"2"}}\n'));
    expect(decide(repo).status).toBe(0);
    const log = fs.readFileSync(path.join(repo.dir, "gradle.log"), "utf8");
    expect(log).toContain("prebuild sees native-module@2.0.0");
    expect(log).not.toContain("native-module@1.0.0");
  });
});

describe("pushed revisions", () => {
  test("keeps distinct non-deletion local oids", () => {
    const zero = "0".repeat(40);
    const stdin = `refs/heads/a aaa refs/heads/a ${zero}\nrefs/heads/b bbb refs/heads/b ${zero}\nrefs/heads/c aaa refs/heads/c ${zero}\n(delete) ${zero} refs/heads/d ccc\n`;
    expect(pushedRevisions(stdin)).toEqual(["aaa", "bbb"]);
  });
});

describe("the active pre-push hook", () => {
  test("builds a pushed branch that is not checked out", () => {
    const repo = makeRepo();
    const remote = fs.mkdtempSync(path.join(os.tmpdir(), "native-remote-"));
    git(remote, "init", "-q", "--bare", "-b", "main");
    git(repo.dir, "remote", "add", "origin", remote);
    git(repo.dir, "push", "-q", "origin", "main");
    git(repo.dir, "fetch", "-q", "origin");
    git(repo.dir, "checkout", "-q", "-b", "native");
    fs.writeFileSync(path.join(repo.dir, "app.json"), '{"expo":{"version":"2"}}\n');
    git(repo.dir, "commit", "-qam", "native change");
    git(repo.dir, "checkout", "-q", "main");

    const real = fs.readFileSync(path.resolve(__dirname, "../../lefthook.yml"), "utf8");
    const nativeJob = real.slice(real.indexOf("- name: native build")).replace("bun scripts/native-build.ts", `${process.execPath} ${cli}`);
    fs.writeFileSync(path.join(repo.dir, "lefthook.yml"), `pre-push:\n  jobs:\n    ${nativeJob}`);
    git(repo.dir, "add", "-A");
    git(repo.dir, "commit", "-qm", "hook");
    execFileSync(path.resolve(__dirname, "../../node_modules/.bin/lefthook"), ["install"], { cwd: repo.dir, env: isolatedEnv });

    const log = path.join(repo.dir, "gradle.log");
    const push = spawnSync("git", ["push", "origin", "native"], {
      cwd: repo.dir,
      encoding: "utf8",
      env: { ...isolatedEnv, FAKE_LOG: log, PATH: `${repo.bin}:${process.env.PATH}` },
    });
    expect(push.status).toBe(0);
    expect(push.stdout + push.stderr).toContain("running Gradle release build");
    expect(fs.readFileSync(log, "utf8")).toContain("gradle");
  }, 60_000);

  test("builds a pushed branch with the lockfile it pushes, not the invoking checkout's", () => {
    const repo = makeRepo();
    const remote = fs.mkdtempSync(path.join(os.tmpdir(), "native-remote-"));
    git(remote, "init", "-q", "--bare", "-b", "main");
    git(repo.dir, "remote", "add", "origin", remote);
    git(repo.dir, "push", "-q", "origin", "main");
    git(repo.dir, "fetch", "-q", "origin");
    git(repo.dir, "checkout", "-q", "-b", "native");
    fs.writeFileSync(path.join(repo.dir, "package.json"), pkg({ a: "1", b: "3" }));
    fs.writeFileSync(path.join(repo.dir, "bun.lock"), "native-module@2.0.0\n");
    git(repo.dir, "commit", "-qam", "bump native module");
    git(repo.dir, "checkout", "-q", "main");

    const real = fs.readFileSync(path.resolve(__dirname, "../../lefthook.yml"), "utf8");
    const nativeJob = real.slice(real.indexOf("- name: native build")).replace("bun scripts/native-build.ts", `${process.execPath} ${cli}`);
    fs.writeFileSync(path.join(repo.dir, "lefthook.yml"), `pre-push:\n  jobs:\n    ${nativeJob}`);
    git(repo.dir, "add", "-A");
    git(repo.dir, "commit", "-qm", "hook");
    execFileSync(path.resolve(__dirname, "../../node_modules/.bin/lefthook"), ["install"], { cwd: repo.dir, env: isolatedEnv });

    const log = path.join(repo.dir, "gradle.log");
    const push = spawnSync("git", ["push", "origin", "native"], {
      cwd: repo.dir,
      encoding: "utf8",
      env: { ...isolatedEnv, FAKE_LOG: log, PATH: `${repo.bin}:${process.env.PATH}` },
    });
    expect(push.status).toBe(0);
    expect(fs.readFileSync(log, "utf8")).toContain("prebuild sees native-module@2.0.0");
  }, 60_000);

  test("a pushed branch whose lockfile matches the checkout is built from a fresh install, not the stale node_modules", () => {
    const repo = makeRepo();
    bump(repo.dir);
    git(repo.dir, "commit", "-qam", "bump native module");
    const remote = fs.mkdtempSync(path.join(os.tmpdir(), "native-remote-"));
    git(remote, "init", "-q", "--bare", "-b", "main");
    git(repo.dir, "remote", "add", "origin", remote);
    git(repo.dir, "push", "-q", "origin", "main");
    git(repo.dir, "fetch", "-q", "origin");
    git(repo.dir, "checkout", "-q", "-b", "native");
    fs.writeFileSync(path.join(repo.dir, "app.json"), '{"expo":{"version":"2"}}\n');
    git(repo.dir, "commit", "-qam", "native change");

    const real = fs.readFileSync(path.resolve(__dirname, "../../lefthook.yml"), "utf8");
    const nativeJob = real.slice(real.indexOf("- name: native build")).replace("bun scripts/native-build.ts", `${process.execPath} ${cli}`);
    fs.writeFileSync(path.join(repo.dir, "lefthook.yml"), `pre-push:\n  jobs:\n    ${nativeJob}`);
    git(repo.dir, "add", "-A");
    git(repo.dir, "commit", "-qm", "hook");
    execFileSync(path.resolve(__dirname, "../../node_modules/.bin/lefthook"), ["install"], { cwd: repo.dir, env: isolatedEnv });

    const log = path.join(repo.dir, "gradle.log");
    const push = spawnSync("git", ["push", "origin", "native"], {
      cwd: repo.dir,
      encoding: "utf8",
      env: { ...isolatedEnv, FAKE_LOG: log, PATH: `${repo.bin}:${process.env.PATH}` },
    });
    expect(push.status).toBe(0);
    expect(fs.readFileSync(log, "utf8")).toContain("prebuild sees native-module@2.0.0");
  }, 60_000);
});
