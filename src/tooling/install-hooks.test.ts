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
});
