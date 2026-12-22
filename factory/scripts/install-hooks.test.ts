import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";

const root = path.resolve(__dirname, "../..");
// Hooks export GIT_DIR and friends; fixtures must not inherit them or they would act on the real repo.
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: "1",
};
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();

const makeCheckout = (hooksPath?: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "install-hooks-"));
  git(dir, "init", "-q");
  fs.mkdirSync(path.join(dir, "scripts"));
  fs.copyFileSync(path.join(root, "scripts/install-hooks.ts"), path.join(dir, "scripts/install-hooks.ts"));
  fs.symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"));
  fs.writeFileSync(path.join(dir, "lefthook.yml"), "pre-push:\n  jobs:\n    - name: probe\n      run: echo PRE_PUSH_RAN\n");
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "base");
  if (hooksPath) git(dir, "config", "core.hooksPath", hooksPath);
  return dir;
};

const install = (dir: string) => spawnSync("bun", [path.join(dir, "scripts/install-hooks.ts")], { cwd: dir, encoding: "utf8", env });
const activeHook = (dir: string) => path.resolve(dir, git(dir, "rev-parse", "--git-path", "hooks/pre-push"));
const runHook = (dir: string) => {
  const r = spawnSync("git", ["hook", "run", "pre-push"], { cwd: dir, encoding: "utf8", env });
  return { stdout: r.stdout + r.stderr };
};

describe("install-hooks", () => {
  test("installs a reachable pre-push hook in a default checkout", () => {
    const dir = makeCheckout();
    install(dir);
    expect(fs.existsSync(activeHook(dir))).toBe(true);
    expect(runHook(dir).stdout).toContain("PRE_PUSH_RAN");
  });

  test("installs a reachable pre-push hook when core.hooksPath is set and empty", () => {
    const dir = makeCheckout(".githooks");
    install(dir);
    expect(spawnSync("git", ["config", "--local", "--get", "core.hooksPath"], { cwd: dir, env }).status).toBe(1);
    expect(fs.existsSync(activeHook(dir))).toBe(true);
    expect(runHook(dir).stdout).toContain("PRE_PUSH_RAN");
  });

  test("leaves a foreign hook alone", () => {
    const dir = makeCheckout(".githooks");
    fs.mkdirSync(path.join(dir, ".githooks"));
    fs.writeFileSync(path.join(dir, ".githooks/pre-push"), "#!/bin/sh\necho mine\n", { mode: 0o755 });
    install(dir);
    expect(runHook(dir).stdout).toContain("mine");
    expect(runHook(dir).stdout).not.toContain("PRE_PUSH_RAN");
  });

  test("re-running refreshes a lefthook-managed hook", () => {
    const dir = makeCheckout(".githooks");
    install(dir);
    install(dir);
    expect(runHook(dir).stdout).toContain("PRE_PUSH_RAN");
  });

  test.each([[".githooks"], [undefined]])("preserves a user wrapper that mentions lefthook (hooksPath %p)", (hooksPath) => {
    const dir = makeCheckout(hooksPath);
    const hooks = hooksPath ? path.join(dir, hooksPath) : path.join(dir, ".git/hooks");
    fs.mkdirSync(hooks, { recursive: true });
    const wrapper = "#!/bin/sh\n# validation wrapper, not lefthook-generated\necho WRAPPER_RAN\nexit 0\n";
    for (const name of ["pre-commit", "pre-push"]) fs.writeFileSync(path.join(hooks, name), wrapper, { mode: 0o755 });
    install(dir);
    for (const name of ["pre-commit", "pre-push"]) {
      expect(fs.readFileSync(path.join(hooks, name), "utf8")).toBe(wrapper);
      expect(fs.existsSync(path.join(hooks, `${name}.old`))).toBe(false);
    }
    expect(runHook(dir).stdout).toContain("WRAPPER_RAN");
  });
});
