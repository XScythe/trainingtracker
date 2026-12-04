import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const script = path.resolve(__dirname, "../../scripts/install-hooks.js");

const makeRepo = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hooks-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  return dir;
};
const install = (cwd: string) => spawnSync("node", [script], { cwd, encoding: "utf8" });

describe("install-hooks", () => {
  it("installs a pre-push check into a fresh repo", () => {
    const repo = makeRepo();
    expect(install(repo).status).toBe(0);
    expect(fs.readFileSync(path.join(repo, ".git/hooks/pre-push"), "utf8")).toContain("bun run check");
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
    execFileSync("git", ["config", "core.hooksPath", shared], { cwd: repo });
    expect(install(repo).status).toBe(0);
    expect(fs.existsSync(path.join(shared, "pre-push"))).toBe(false);
  });
});
