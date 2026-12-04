import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const script = path.resolve(__dirname, "../../scripts/install-hooks.js");

// Isolate fixtures from the developer's global and system git config (e.g. a global core.hooksPath), and from the
// GIT_DIR/GIT_INDEX_FILE a git hook sets: inherited, they make `git init` and `git config` below write to the real repo.
const repoVars = execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).split("\n").filter(Boolean);
const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1" };
for (const name of repoVars) Reflect.deleteProperty(env, name);

const makeRepo = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hooks-"));
  execFileSync("git", ["init", "-q"], { cwd: dir, env });
  return dir;
};
const install = (cwd: string) => spawnSync("node", [script], { cwd, env, encoding: "utf8" });

describe("install-hooks", () => {
  it("installs lefthook pre-commit and pre-push hooks into a fresh repo", () => {
    const repo = makeRepo();
    fs.copyFileSync(path.resolve(__dirname, "../../lefthook.yml"), path.join(repo, "lefthook.yml"));
    expect(install(repo).status).toBe(0);
    expect(fs.readFileSync(path.join(repo, ".git/hooks/pre-push"), "utf8")).toContain("lefthook");
    expect(fs.readFileSync(path.join(repo, ".git/hooks/pre-commit"), "utf8")).toContain("lefthook");
  });

  it("warns instead of failing when the developer has a global core.hooksPath", () => {
    const repo = makeRepo();
    const globalConfig = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gitcfg-")), "config");
    fs.writeFileSync(globalConfig, "[core]\n\thooksPath = /nonexistent/shared-hooks\n");
    const result = spawnSync("node", [script], { cwd: repo, env: { ...env, GIT_CONFIG_GLOBAL: globalConfig }, encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("core.hooksPath is set");
  });

  it("leaves an existing pre-push hook untouched and does not fail", () => {
    const repo = makeRepo();
    const hook = path.join(repo, ".git/hooks/pre-push");
    const original = "#!/bin/sh\nexec other-tool\n";
    fs.writeFileSync(hook, original, { mode: 0o755 });
    expect(install(repo).status).toBe(0);
    expect(fs.readFileSync(hook, "utf8")).toBe(original);
  });

  it("does not install into a shared core.hooksPath", () => {
    const repo = makeRepo();
    const shared = fs.mkdtempSync(path.join(os.tmpdir(), "shared-"));
    execFileSync("git", ["config", "core.hooksPath", shared], { cwd: repo, env });
    expect(install(repo).status).toBe(0);
    expect(fs.existsSync(path.join(shared, "pre-push"))).toBe(false);
  });

  it("replaces a local core.hooksPath that points at an empty directory with the standard hooks", () => {
    for (const setting of [".githooks", fs.mkdtempSync(path.join(os.tmpdir(), "empty-"))]) {
      const repo = makeRepo();
      fs.copyFileSync(path.resolve(__dirname, "../../lefthook.yml"), path.join(repo, "lefthook.yml"));
      fs.mkdirSync(path.join(repo, ".githooks"));
      execFileSync("git", ["config", "core.hooksPath", setting], { cwd: repo, env });
      expect(install(repo).status).toBe(0);
      const left = spawnSync("git", ["config", "--local", "--get", "core.hooksPath"], { cwd: repo, env, encoding: "utf8" });
      expect(left.stdout.trim()).toBe("");
      expect(fs.readFileSync(path.join(repo, ".git/hooks/pre-commit"), "utf8")).toContain("lefthook");
    }
  });

  it("installs into the shared hooks directory of a linked worktree", () => {
    const repo = makeRepo();
    fs.copyFileSync(path.resolve(__dirname, "../../lefthook.yml"), path.join(repo, "lefthook.yml"));
    const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, env });
    git("add", "lefthook.yml");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "i");
    const wt = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "wt-")), "w");
    git("worktree", "add", "-q", wt);
    expect(install(wt).status).toBe(0);
    expect(fs.readFileSync(path.join(repo, ".git/hooks/pre-commit"), "utf8")).toContain("lefthook");
  });
});
