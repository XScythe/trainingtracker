import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gitleaksScope, toolBinDir } from "../../scripts/guards";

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
