// merge-main.ts: which conflicts it resolves without an agent, and a real merge in a scratch repository.
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeJson, mergeMain, resolveText } from "./merge-main";

setDefaultTimeout(60_000);

/** A diff3 conflict: ours, the merge base, theirs. */
const conflict = (ours: string[], base: string[], theirs: string[]) =>
  ["<<<<<<< HEAD", ...ours, "||||||| base", ...base, "=======", ...theirs, ">>>>>>> origin/main"].join("\n");

describe("resolveText", () => {
  test("a file without conflicts is unchanged", () => {
    expect(resolveText("a\nb\n")).toEqual({ text: "a\nb\n", hunks: 0 });
  });

  test("import statements merge per module: both sides' names, less the ones either side removed", () => {
    const text = conflict(
      ['import { a, b, c } from "./x";', 'import { Ours } from "./ours";'],
      ['import { a, b } from "./x";'],
      ['import { a, d } from "./x";', 'import { Theirs } from "./theirs";'],
    );
    expect(resolveText(text)?.text.split("\n")).toEqual([
      'import { a, c, d } from "./x";',
      'import { Ours } from "./ours";',
      'import { Theirs } from "./theirs";',
    ]);
  });

  test("a default import and a type import keep their kind", () => {
    const text = conflict(
      ['import React from "react";', 'import type { A, B } from "./t";'],
      ['import type { A } from "./t";'],
      ['import type { A, C } from "./t";'],
    );
    expect(resolveText(text)?.text.split("\n")).toEqual(['import React from "react";', 'import type { A, B, C } from "./t";']);
  });

  test("names inside one multi-line import list merge as lines", () => {
    const text = `import {\n${conflict(["  Alpha,", "  Beta,"], ["  Alpha,"], ["  Alpha,", "  Gamma,"])}\n} from "./x";`;
    expect(resolveText(text)?.text).toBe('import {\n  Alpha,\n  Beta,\n  Gamma,\n} from "./x";');
  });

  test("lines both sides only added at one place: ours, then theirs", () => {
    const text = `before\n${conflict(["  ours();"], [], ["  theirs();"])}\nafter`;
    expect(resolveText(text)).toEqual({ text: "before\n  ours();\n  theirs();\nafter", hunks: 1 });
  });

  test("the same edit on both sides is taken once", () => {
    expect(resolveText(conflict(["x = 2;"], ["x = 1;"], ["x = 2;"]))?.text).toBe("x = 2;");
  });

  test.each([
    ["both edited the same line", conflict(["x = 2;"], ["x = 1;"], ["x = 3;"])],
    ["one edited, the other added", conflict(["x = 2;", "y();"], ["x = 1;"], ["x = 1;", "z();"])],
    [
      "an edited import beside code",
      conflict(['import { a } from "./a";', "run();"], ['import { z } from "./z";'], ['import { b } from "./b";']),
    ],
    ["a doc comment both rewrote", conflict(["/** Units and rest. */"], ["/** Rest. */"], ["/** Rest and Backups. */"])],
    ["an unterminated conflict", "<<<<<<< HEAD\nx\n||||||| base\n=======\ny"],
  ])("leaves %s", (_what, text) => {
    expect(resolveText(text)).toBeNull();
  });

  test("one hunk that needs judgement leaves the whole file", () => {
    const text = [conflict(['import { a } from "./a";'], [], ['import { b } from "./b";']), conflict(["1"], ["0"], ["2"])].join("\n");
    expect(resolveText(text)).toBeNull();
  });
});

describe("mergeJson", () => {
  test("dependencies both sides added are both kept, in sorted order when both sides were sorted", () => {
    const base = { name: "app", dependencies: { a: "1", c: "1" } };
    const ours = { name: "app", dependencies: { a: "1", b: "1", c: "1" } };
    const theirs = { name: "app", dependencies: { a: "2", c: "1", d: "1" } };
    expect(JSON.stringify(mergeJson(base, ours, theirs))).toBe(
      JSON.stringify({ name: "app", dependencies: { a: "2", b: "1", c: "1", d: "1" } }),
    );
  });

  test("a key one side removed stays removed", () => {
    expect(mergeJson({ a: 1, b: 1 }, { a: 1 }, { a: 1, b: 1, c: 1 })).toEqual({ a: 1, c: 1 });
  });

  test("the same key changed two ways is refused", () => {
    expect(() => mergeJson({ v: "1" }, { v: "2" }, { v: "3" })).toThrow("both sides changed $.v");
  });
});

describe("mergeMain in a real repository", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** An origin with `main` and a PR branch that conflict in `src/a.ts`, and a clone to work from. */
  const repos = (ours: string, theirs: string) => {
    const root = mkdtempSync(join(tmpdir(), "merge-main-test-"));
    dirs.push(root);
    const origin = join(root, "origin.git");
    const work = join(root, "work");
    const git = (cwd: string, ...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main", ...args], {
        cwd,
        encoding: "utf8",
      });
    git(root, "init", "-q", "--bare", origin);
    git(root, "clone", "-q", origin, work);
    const write = (file: string, text: string) => writeFileSync(join(work, file), text);
    write("package.json", '{ "name": "x" }\n');
    write("a.ts", 'import { a } from "./lib";\n\nexport const x = a;\n');
    git(work, "add", ".");
    git(work, "commit", "-qm", "base");
    git(work, "push", "-q", "origin", "HEAD:main");
    git(work, "checkout", "-qb", "factory/issue-1-x");
    write("a.ts", ours);
    git(work, "commit", "-qam", "ours");
    git(work, "push", "-q", "origin", "factory/issue-1-x");
    git(work, "checkout", "-q", "main");
    write("a.ts", theirs);
    git(work, "commit", "-qam", "theirs");
    git(work, "push", "-q", "origin", "main");
    return { work, git };
  };
  // `bun install` with no dependencies is quick and needs no network; `true` stands in for the full check.
  const options = (repo: string, check = ["true"]) => ({ branch: "factory/issue-1-x", repo, check, push: true });

  test("an import conflict is merged, checked, committed and pushed to the PR branch", () => {
    const { work, git } = repos(
      'import { a, b } from "./lib";\n\nexport const x = a;\nexport const y = b;\n',
      'import { a, c } from "./lib";\n\nexport const x = a;\nexport const z = c;\n',
    );
    const result = mergeMain(options(work));
    expect(result).toEqual({ outcome: "pushed", resolved: ["a.ts"], left: [] });
    git(work, "fetch", "-q", "origin");
    expect(git(work, "show", "origin/factory/issue-1-x:a.ts")).toContain('import { a, b, c } from "./lib";');
    expect(git(work, "log", "-1", "--format=%P", "origin/factory/issue-1-x").trim().split(" ")).toHaveLength(2);
  });

  test("a conflict that needs judgement pushes nothing and names the file", () => {
    const { work, git } = repos(
      'import { a } from "./lib";\n\nexport const x = a + 1;\n',
      'import { a } from "./lib";\n\nexport const x = a + 2;\n',
    );
    const before = git(work, "rev-parse", "origin/factory/issue-1-x");
    expect(mergeMain(options(work))).toMatchObject({ outcome: "left", left: ["a.ts"] });
    git(work, "fetch", "-q", "origin");
    expect(git(work, "rev-parse", "origin/factory/issue-1-x")).toBe(before);
  });

  test("a failing check pushes nothing, and no worktree is left behind", () => {
    const { work, git } = repos(
      'import { a, b } from "./lib";\n\nexport const x = a;\n',
      'import { a, c } from "./lib";\n\nexport const x = a;\n',
    );
    const before = git(work, "rev-parse", "origin/factory/issue-1-x");
    expect(mergeMain(options(work, ["false"]))).toMatchObject({ outcome: "left", reason: expect.stringContaining("the check failed") });
    git(work, "fetch", "-q", "origin");
    expect(git(work, "rev-parse", "origin/factory/issue-1-x")).toBe(before);
    expect(git(work, "worktree", "list").trim().split("\n")).toHaveLength(1);
    expect(readFileSync(join(work, "a.ts"), "utf8")).toContain('"./lib"');
  });
});
