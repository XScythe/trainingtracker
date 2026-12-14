import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gitleaksScope, guardsFor, toolBinDir } from "../../scripts/guards";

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

describe("the guards a run needs", () => {
  const names = (quick: boolean, staged: string[] | null) => guardsFor(quick, staged).map((g) => g.name);
  const all = ["repo-guards", "raw-palette", "ui-primitives", "glossary-words", "gitleaks", "actionlint", "zizmor"];

  test("a full run, or a quick one that cannot list the staged files or has none staged, runs every guard", () => {
    expect(names(false, ["docs/x.md"])).toEqual(all);
    expect(names(true, null)).toEqual(all);
    expect(names(true, [])).toEqual(all);
  });

  test("a quick run skips the scans that read none of the staged files, never the secret and repo guards", () => {
    expect(names(true, ["docs/x.md"])).toEqual(["repo-guards", "gitleaks"]);
    expect(names(true, ["src/domain/plates.ts"])).toEqual(["repo-guards", "glossary-words", "gitleaks"]);
    expect(names(true, ["app/index.tsx"])).toEqual(["repo-guards", "raw-palette", "ui-primitives", "glossary-words", "gitleaks"]);
    expect(names(true, ["src/theme/raw-palette-allowlist.json"])).toEqual(["repo-guards", "raw-palette", "glossary-words", "gitleaks"]);
    expect(names(true, ["GLOSSARY.md"])).toEqual(["repo-guards", "glossary-words", "gitleaks"]);
    expect(names(true, [".github/workflows/check.yml"])).toEqual(["repo-guards", "gitleaks", "actionlint", "zizmor"]);
  });

  test("a dependency or the guards themselves run every guard", () => {
    for (const file of ["package.json", "bun.lock", "scripts/guards.ts"]) expect([file, names(true, [file])]).toEqual([file, all]);
  });
});
