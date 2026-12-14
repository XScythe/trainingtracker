// merge-main.ts: which conflicts it resolves without an agent, and a real merge in a scratch repository.
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { lockProblem, mergeJson, mergeMain, resolveText } from "./merge-main";

setDefaultTimeout(60_000);

/**
 * `mergeMain` commits as whoever Git says the repository's user is. A CI runner has none configured and Git cannot guess
 * one there, while a developer's machine often can: every scratch clone forbids the guess, so both behave the same.
 */
function identify(work: string) {
  for (const [key, value] of Object.entries({ "user.useConfigOnly": "true", "user.name": "t", "user.email": "t@t" }))
    execFileSync("git", ["config", key, value], { cwd: work });
}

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

describe("resolveText: additions keep their sequence and multiplicity", () => {
  test.each([
    ["a line one side added twice", ["repeat", "repeat"], ["other"]],
    ["a line each side added", ["same();", "mine();"], ["theirs();", "same();"]],
    ["two test blocks that close alike", ['test("a", () => {', "  go();", "});", ""], ['test("b", () => {', "  go();", "});", ""]],
    ["the same closing lines twice on one side", ["{", "}", "{", "}"], ["y();"]],
    ["a blank line on each side of one addition", ["", "a();", ""], ["b();"]],
  ])("%s", (_what, ours, theirs) => {
    expect(resolveText(conflict(ours, [], theirs))?.text.split("\n")).toEqual([...ours, ...theirs]);
  });

  test.each([
    ["both replaced a blank line", conflict(["mine();"], [""], ["theirs();"])],
    ["both replaced two blank lines", conflict(["mine();"], ["", ""], ["theirs();"])],
    ["both replaced a whitespace-only line", conflict(["  mine();"], ["    "], ["  theirs();"])],
    ["one side removed the blank line the other replaced", conflict([], [""], ["theirs();"])],
    ["one addition is the start of the other", conflict(["register();"], [], ["register();", "more();"])],
    ["one addition is the end of the other", conflict(["more();", "register();"], [], ["register();"])],
    ["one addition sits inside the other", conflict(["register();"], [], ["a();", "register();", "b();"])],
  ])("leaves a hunk where %s", (_what, text) => {
    expect(resolveText(text)).toBeNull();
  });

  // Two additions that open alike are two versions of one thing: keeping both would write it twice.
  test.each([
    ["a section under one heading", "docs/a.md", ["## Charts", "", "dots"], ["## Charts", "", "a ring"]],
    ["a function of one signature", "a.ts", ["function go() {", "  a();", "}"], ["function go() {", "  b();", "}"]],
    ["the same heading after blank lines", "README.md", ["", "## Icons", "one"], ["## Icons", "two"]],
    ["the same step at another indent", "ci.yml", ["  - name: check", "    run: a"], ["- name: check", "  run: b"]],
    ["the same comment over two entries", ".gitignore", ["# builds", "dist"], ["# builds", "out"]],
  ])("leaves a hunk where both added %s", (_what, path, ours, theirs) => {
    expect(resolveText(conflict(ours, [], theirs), path)).toBeNull();
  });
});

/** The conflict between `before` and `after`: a hunk in the middle of a file. */
const inside = (before: string, hunk: string, after: string) => `${before}\n${hunk}\n${after}\n`;
const swap = conflict(["  one,"], ["  zero,"], ["  two,"]);

describe("resolveText: import lists are recognised from the file's syntax", () => {
  test.each([
    ["an array", inside("const x = [", swap, "];")],
    ["an object", inside("const x = {", swap, "};")],
    ["call arguments", inside("run(", swap, ");")],
    ["a parameter list", inside("function f(", swap, ") {}")],
    ["an export list", inside("export {", swap, '} from "./x";')],
    ["an enum", inside("enum E {", swap, "}")],
    ["an import list written inside a template literal", inside("const fixture = `\nimport {", swap, '} from "./x";\n`;')],
    ["an import list written inside a block comment", inside("/*\nimport {", swap, '} from "./x";\n*/')],
  ])("lines replaced in %s are left", (_what, text) => {
    expect(resolveText(text)).toBeNull();
  });

  test("the same names added to an array are additions, both kept", () => {
    const text = inside("const x = [", conflict(["  one,"], [], ["  two,"]), "];");
    expect(resolveText(text)?.text).toBe("const x = [\n  one,\n  two,\n];\n");
  });

  test("a file that is not a script has no import lists", () => {
    const text = inside("import {", swap, '} from "./x";');
    expect(resolveText(text, "notes.md")).toBeNull();
    expect(resolveText(text, "a.tsx")?.text).toBe('import {\n  one,\n  two,\n} from "./x";\n');
  });
});

describe("resolveText: every binding either side retains survives an import merge", () => {
  const merged = (ours: string[], base: string[], theirs: string[]) => resolveText(conflict(ours, base, theirs))?.text.split("\n") ?? null;

  test.each([
    [
      "a default import keeps its binding when both sides empty the named list",
      ['import both, { b } from "m";'],
      ['import both, { a, b } from "m";'],
      ['import both, { a } from "m";'],
      ['import both from "m";'],
    ],
    [
      "a default import added by one side, a name by the other",
      ['import D, { a } from "m";'],
      ['import { a } from "m";'],
      ['import { a, c } from "m";'],
      ['import D, { a, c } from "m";'],
    ],
    [
      "a default import renamed by one side, a name added by the other",
      ['import E from "m";'],
      ['import D from "m";'],
      ['import D, { c } from "m";'],
      ['import E, { c } from "m";'],
    ],
    [
      "a statement one side removed, a name the other added to it",
      ['import { z } from "z";'],
      ['import { a } from "m";', 'import { z } from "z";'],
      ['import { a, c } from "m";', 'import { z } from "z";'],
      ['import { z } from "z";', 'import { c } from "m";'],
    ],
    [
      "a type import both sides empty is dropped",
      ['import type { b } from "m";'],
      ['import type { a, b } from "m";'],
      ['import type { a } from "m";'],
      [""],
    ],
  ])("%s", (_what, ours, base, theirs, expected) => {
    expect(merged(ours, base, theirs)).toEqual(expected);
  });

  test("a default import keeps its binding when the named lines of its list are all removed", () => {
    const text = `import both, {\n${conflict(["  b,"], ["  a,", "  b,"], ["  a,"])}\n} from "m";`;
    expect(resolveText(text)?.text).toBe('import both, {\n} from "m";');
  });

  test("two names listed under one local name are left", () => {
    const text = `import {\n${conflict(["  a as x,"], ["  z,"], ["  b as x,"])}\n} from "m";`;
    expect(resolveText(text)).toBeNull();
  });

  test.each([
    [
      "both sides empty a value import they both keep (it still loads the module)",
      ['import { b } from "m";'],
      ['import { a, b } from "m";'],
      ['import { a } from "m";'],
    ],
    ["both sides renamed the default", ['import E from "m";'], ['import D from "m";'], ['import F from "m";']],
    [
      "one side has two statements for one module",
      ['import { a } from "m";', 'import { b } from "m";'],
      ['import { z } from "m";'],
      ['import { z, c } from "m";'],
    ],
    ["two modules bind one name", ['import { a } from "m";'], ['import { z } from "z";'], ['import { a } from "n";']],
    ["an import has a comment", ['import { a } from "m"; // why'], ['import { z } from "m";'], ['import { b } from "m";']],
    ["a list has a comment", ['import { a /* why */ } from "m";'], ['import { z } from "m";'], ['import { b } from "m";']],
    ["a side-effect import changed", ['import "./a";'], ['import "./z";'], ['import "./b";']],
    ["a namespace import changed", ['import * as a from "m";'], ['import * as z from "m";'], ['import * as b from "m";']],
    [
      "one name is imported as a type and as a value",
      ['import { type A } from "m";'],
      ['import { z } from "m";'],
      ['import { A } from "m";'],
    ],
  ])("leaves a hunk where %s", (_what, ours, base, theirs) => {
    expect(merged(ours, base, theirs)).toBeNull();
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

  test.each([
    ["a string", "url"],
    ["a number", 1],
    ["a boolean", false],
    ["null", null],
    ["an array", ["url"]],
    ["an empty string", ""],
    ["zero", 0],
    ["an empty array", []],
  ])("two objects replacing %s are two replacements of one value, at any depth", (_what, was) => {
    const [ours, theirs] = [{ type: "git" }, { url: "u" }];
    expect(() => mergeJson({ repository: was }, { repository: ours }, { repository: theirs })).toThrow("both sides changed $.repository");
    expect(() => mergeJson({ a: { b: was } }, { a: { b: ours } }, { a: { b: theirs } })).toThrow("both sides changed $.a.b");
    expect(() => mergeJson(was, ours, theirs)).toThrow("both sides changed $");
  });

  // npm has packages of these names; an object inherits a member of each.
  test.each(["constructor", "toString", "hasOwnProperty", "valueOf", "__proto__"])("a key named %s is kept like any other", (name) => {
    const object = (...keys: string[]) => JSON.parse(`{ ${keys.map((k) => `"${k}": "1"`).join(", ")} }`);
    const holds = (merged: unknown, ...keys: string[]) => expect(Object.keys(merged as object).sort()).toEqual(keys.sort());
    holds(mergeJson(object(), object("a"), object(name)), "a", name);
    holds(mergeJson(object(), object(name), object("a")), "a", name);
    holds(mergeJson(object("a"), object("a", "b"), object("a", name)), "a", "b", name);
    holds(mergeJson(object("a", name), object("a", name, "b"), object("a")), "a", "b");
    expect(() => mergeJson(object(), object(name), JSON.parse(`{ "${name}": "2" }`))).toThrow(`both sides changed $.${name}`);
  });

  test("two objects added under a new key, or edits inside one that existed, merge", () => {
    expect(mergeJson({}, { r: { type: "git" } }, { r: { url: "u" } })).toEqual({ r: { type: "git", url: "u" } });
    expect(mergeJson({ r: { a: 1 } }, { r: { a: 1, b: 2 } }, { r: { a: 1, c: 3 } })).toEqual({ r: { a: 1, b: 2, c: 3 } });
    expect(mergeJson({ r: {} }, { r: { b: 2 } }, { r: { c: 3 } })).toEqual({ r: { b: 2, c: 3 } });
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
    identify(work);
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

  test("a merge that only puts both sides' additions together leaves the PR's edits unchanged", () => {
    const { work } = repos(
      'import { a } from "./lib";\n\nexport const x = a;\nexport const y = a;\n',
      'import { a } from "./lib";\n\nexport const x = a;\nexport const z = a;\n',
    );
    expect(mergeMain(options(work))).toMatchObject({ outcome: "pushed", edited: false });
  });

  test("a merge that rewrites a line the PR wrote says so, and names the head it pushed and the one before", () => {
    const { work, git } = repos(
      'import { a, b } from "./lib";\n\nexport const x = a;\nexport const y = b;\n',
      'import { a, c } from "./lib";\n\nexport const x = a;\nexport const z = c;\n',
    );
    const previous = git(work, "rev-parse", "origin/factory/issue-1-x").trim();
    const result = mergeMain(options(work));
    git(work, "fetch", "-q", "origin");
    const head = git(work, "rev-parse", "origin/factory/issue-1-x").trim();
    expect(result).toMatchObject({ outcome: "pushed", edited: true, previous, head });
  });

  test("an import conflict is merged, checked, committed and pushed to the PR branch", () => {
    const { work, git } = repos(
      'import { a, b } from "./lib";\n\nexport const x = a;\nexport const y = b;\n',
      'import { a, c } from "./lib";\n\nexport const x = a;\nexport const z = c;\n',
    );
    const result = mergeMain(options(work));
    expect(result).toMatchObject({ outcome: "pushed", resolved: ["a.ts"], left: [] });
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

/**
 * A bare origin with `main` and a PR branch made from three working-tree states, and a clone to work from. Each state
 * edits the files the one before it left (`theirs` starts from `base`).
 */
function scratchRepo(states: { base: (at: Tree) => void; ours: (at: Tree) => void; theirs: (at: Tree) => void }) {
  const root = mkdtempSync(join(tmpdir(), "merge-main-test-"));
  const origin = join(root, "origin.git");
  const work = join(root, "work");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main", ...args], {
      cwd,
      encoding: "utf8",
    });
  git(root, "init", "-q", "--bare", origin);
  git(root, "clone", "-q", origin, work);
  identify(work);
  const tree: Tree = {
    root,
    work,
    write: (file, content) => {
      mkdirSync(dirname(join(work, file)), { recursive: true });
      writeFileSync(join(work, file), content);
    },
    git: (...args) => git(work, ...args),
  };
  const commit = (edit: (at: Tree) => void, message: string) => {
    edit(tree);
    git(work, "add", "-A");
    git(work, "commit", "-qm", message, "--allow-empty");
  };
  commit((at) => {
    at.write("package.json", '{ "name": "x" }\n');
    states.base(at);
  }, "base");
  git(work, "push", "-q", "origin", "HEAD:main");
  git(work, "checkout", "-qb", "factory/issue-1-x");
  commit(states.ours, "ours");
  git(work, "push", "-q", "origin", "factory/issue-1-x");
  git(work, "checkout", "-q", "main");
  commit(states.theirs, "theirs");
  git(work, "push", "-q", "origin", "main");
  return {
    ...tree,
    branch: () => git(work, "ls-remote", "origin", "refs/heads/factory/issue-1-x").split("\t")[0],
    show: (file: string) => {
      git(work, "fetch", "-q", "origin");
      return git(work, "show", `origin/factory/issue-1-x:${file}`);
    },
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}
type Tree = { root: string; work: string; write: (file: string, content: string | Uint8Array) => void; git: (...args: string[]) => string };
const merge = (repo: string) => mergeMain({ branch: "factory/issue-1-x", repo, check: ["true"], push: true });

const lines = (...extra: string[]) => `${["export const a = 1;", "export const b = 2;", ...extra].join("\n")}\n`;
const nothing = () => {};

describe("mergeMain resolves only the unmerged entries it can verify", () => {
  const dirs: { remove: () => void }[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) dir.remove();
  });
  const run = (states: Parameters<typeof scratchRepo>[0]) => {
    const repo = scratchRepo(states);
    dirs.push(repo);
    const before = repo.branch();
    const result = merge(repo.work);
    return { result, moved: repo.branch() !== before, repo };
  };

  const file = (path: string, content: string | Uint8Array) => (at: Tree) => at.write(path, content);
  const remove = (path: string) => (at: Tree) => void at.git("rm", "-q", path);
  const move = (from: string, to: string) => (at: Tree) => {
    mkdirSync(dirname(join(at.work, to)), { recursive: true });
    at.git("mv", from, to);
  };
  const link = (path: string, target: string) => (at: Tree) => {
    rmSync(join(at.work, path), { force: true });
    symlinkSync(target, join(at.work, path));
  };
  const bytes = (...b: number[]) => new Uint8Array(b);
  /** A submodule at `sub`, without a clone of it: its empty directory keeps the entry through `git add -A`. */
  const gitlink = (digit: string) => (at: Tree) => {
    mkdirSync(join(at.work, "sub"), { recursive: true });
    at.git("update-index", "--add", "--cacheinfo", `160000,${digit.repeat(40)},sub`);
  };
  const both =
    (...edits: ((at: Tree) => void)[]) =>
    (at: Tree) => {
      for (const edit of edits) edit(at);
    };
  const long = Array.from({ length: 8 }, (_, i) => `export const n${i} = ${i};\n`).join("");

  type Case = [string, string, (at: Tree) => void, (at: Tree) => void, (at: Tree) => void];
  const unsupported: Case[] = [
    ["modify/delete", "f.ts", file("f.ts", long), file("f.ts", `${long}// ours\n`), remove("f.ts")],
    ["delete/modify", "f.ts", file("f.ts", long), remove("f.ts"), file("f.ts", `${long}// theirs\n`)],
    ["rename/delete", "g.ts", file("f.ts", long), move("f.ts", "g.ts"), remove("f.ts")],
    ["delete/rename", "g.ts", file("f.ts", long), remove("f.ts"), move("f.ts", "g.ts")],
    ["rename/rename", "g.ts", file("f.ts", long), move("f.ts", "g.ts"), move("f.ts", "h.ts")],
    ["add/add of text", "f.ts", nothing, file("f.ts", "export const a = 1;\n"), file("f.ts", "export const b = 2;\n")],
    ["rename/add", "g.ts", file("f.ts", long), move("f.ts", "g.ts"), file("g.ts", "export const other = 1;\n")],
    ["binary modify/modify", "f.bin", file("f.bin", bytes(0, 1)), file("f.bin", bytes(0, 2)), file("f.bin", bytes(0, 3))],
    ["binary add/add", "f.bin", nothing, file("f.bin", bytes(0, 0xff, 2)), file("f.bin", bytes(0, 0xfe, 3))],
    [
      "text that is not UTF-8",
      "f.txt",
      file("f.txt", bytes(0x61, 0x0a)),
      file("f.txt", bytes(0x61, 0x0a, 0xe9, 0x0a)),
      file("f.txt", bytes(0x61, 0x0a, 0xe8, 0x0a)),
    ],
    [
      "a file Git was told not to merge",
      "f.ts",
      both(file("f.ts", lines()), file(".gitattributes", "f.ts -merge\n")),
      file("f.ts", lines("export const c = 3;")),
      file("f.ts", lines("export const d = 4;")),
    ],
    ["symlink modify/modify", "l", link("l", "a"), link("l", "b"), link("l", "c")],
    ["a file against a directory", "f", nothing, file("f", "x\n"), file("f/x", "y\n")],
    ["a file that became a symlink", "f", file("f", "a\n"), link("f", "z"), file("f", "a\nb\n")],
    [
      "one side changed the mode",
      "f.ts",
      file("f.ts", lines()),
      both(file("f.ts", lines("export const c = 3;")), (at) => chmodSync(join(at.work, "f.ts"), 0o755)),
      file("f.ts", lines("export const d = 4;")),
    ],
    ["a file added under a renamed directory", "e/new.ts", file("d/a.ts", long), move("d", "e"), file("d/new.ts", "export {};\n")],
    [
      "a directory renamed two ways, which leaves no unmerged entry",
      "d",
      both(file("d/a.ts", long), file("d/b.ts", long.replaceAll("n", "m")), file("c.ts", lines())),
      both(move("d/a.ts", "e/a.ts"), move("d/b.ts", "g/b.ts"), file("c.ts", lines("export const c = 3;"))),
      both(file("d/new.ts", "export {};\n"), file("c.ts", lines("export const d = 4;"))),
    ],
    [
      "conflict markers the file already had",
      "f.ts",
      file("f.ts", "const t = `\n=======\n`;\n"),
      file("f.ts", "const t = `\n=======\n`;\nexport const c = 3;\n"),
      file("f.ts", "const t = `\n=======\n`;\nexport const d = 4;\n"),
    ],
    [
      "conflict markers of another length",
      "f.ts",
      both(file("f.ts", lines()), file(".gitattributes", "f.ts conflict-marker-size=9\n")),
      file("f.ts", lines("export const c = 3;")),
      file("f.ts", lines("export const d = 4;")),
    ],
    [
      "a nested manifest modify/delete",
      "m/package.json",
      file("m/package.json", '{ "name": "m" }\n'),
      file("m/package.json", '{ "name": "m", "version": "1" }\n'),
      remove("m/package.json"),
    ],
    [
      "a nested manifest add/add",
      "m/package.json",
      nothing,
      file("m/package.json", '{ "a": 1 }\n'),
      file("m/package.json", '{ "b": 2 }\n'),
    ],
    ["a CRLF file, whose markers are not read", "f.txt", file("f.txt", "a\r\n"), file("f.txt", "a\r\nb\r\n"), file("f.txt", "a\r\nc\r\n")],
    ["a submodule both sides moved", "sub", gitlink("1"), gitlink("2"), gitlink("3")],
    [
      "a manifest string both sides replaced with objects",
      "package.json",
      file("package.json", '{ "repository": "url" }\n'),
      file("package.json", '{ "repository": { "type": "git" } }\n'),
      file("package.json", '{ "repository": { "url": "u" } }\n'),
    ],
    [
      "a nested manifest null both sides replaced with objects",
      "m/package.json",
      file("m/package.json", '{ "a": null }\n'),
      file("m/package.json", '{ "a": { "b": 1 } }\n'),
      file("m/package.json", '{ "a": { "c": 2 } }\n'),
    ],
    ["a lockfile modify/delete", "bun.lock", file("bun.lock", "{}\n"), remove("bun.lock"), file("bun.lock", '{ "lockfileVersion": 1 }\n')],
    ["a lockfile add/add", "bun.lock", nothing, file("bun.lock", "{}\n"), file("bun.lock", '{ "lockfileVersion": 1 }\n')],
  ];

  test.each(unsupported)("leaves %s, and the branch stays where it was", (_what, path, base, ours, theirs) => {
    const { result, moved } = run({ base, ours, theirs });
    expect(result).toMatchObject({ outcome: "left", left: expect.arrayContaining([path]) });
    expect(moved).toBe(false);
  });

  test.each<[string, (at: Tree) => void, (at: Tree) => void, (at: Tree) => void, string]>([
    [
      "a text modify/modify",
      file("f.ts", lines()),
      file("f.ts", lines("export const c = 3;")),
      file("f.ts", lines("export const d = 4;")),
      "f.ts",
    ],
    [
      "a rename beside a modify",
      file("f.ts", long),
      both(move("f.ts", "g.ts"), file("g.ts", `${long}export const c = 3;\n`)),
      file("f.ts", `${long}export const d = 4;\n`),
      "g.ts",
    ],
    [
      "an executable both sides edited",
      both(file("f.ts", lines()), (at) => chmodSync(join(at.work, "f.ts"), 0o755)),
      file("f.ts", lines("export const c = 3;")),
      file("f.ts", lines("export const d = 4;")),
      "f.ts",
    ],
    [
      "a path with spaces, brackets and accents",
      file("app/[id] é.ts", lines()),
      file("app/[id] é.ts", lines("export const c = 3;")),
      file("app/[id] é.ts", lines("export const d = 4;")),
      "app/[id] é.ts",
    ],
  ])("resolves %s", (_what, base, ours, theirs, path) => {
    const { result, repo } = run({ base, ours, theirs });
    expect(result).toMatchObject({ outcome: "pushed", resolved: [path], left: [] });
    expect(repo.show(path)).toContain("export const c = 3;\nexport const d = 4;\n");
  });
});

/** An npm registry on localhost, in its own process (`mergeMain` blocks this one while `bun install` asks it). */
const REGISTRY = `
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
const dir = process.argv[2];
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(request) {
    const path = new URL(request.url).pathname.slice(1);
    if (path.endsWith(".tgz")) return new Response(Bun.file(join(dir, path)));
    const published = JSON.parse(readFileSync(join(dir, "published.json"), "utf8"))[path];
    if (!published) return new Response("{}", { status: 404 });
    const versions = Object.fromEntries(Object.entries(published).map(([version, dependencies]) => {
      const file = path + "-" + version + ".tgz";
      const integrity = "sha512-" + createHash("sha512").update(readFileSync(join(dir, file))).digest("base64");
      return [version, { name: path, version, dependencies, dist: { integrity, tarball: new URL("/" + file, request.url).href } }];
    }));
    return Response.json({ name: path, versions, "dist-tags": { latest: Object.keys(published).at(-1) } });
  },
});
console.log(server.port);
`;

describe("mergeMain keeps every lockfile resolution, or leaves the conflict", () => {
  let dir: string;
  let server: ReturnType<typeof Bun.spawn>;
  let port: number;
  const repositories: { remove: () => void }[] = [];
  let published: Record<string, Record<string, Record<string, string>>> = {};

  const publish = (name: string, version: string, dependencies: Record<string, string> = {}) => {
    const pkg = join(dir, "pack", "package");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name, version, dependencies }));
    execFileSync("tar", ["-czf", join(dir, `${name}-${version}.tgz`), "-C", join(dir, "pack"), "package"]);
    published[name] = { ...published[name], [version]: dependencies };
    writeFileSync(join(dir, "published.json"), JSON.stringify(published));
  };

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "merge-main-registry-"));
    writeFileSync(join(dir, "registry.ts"), REGISTRY);
    server = Bun.spawn([process.execPath, join(dir, "registry.ts"), dir], { stdout: "pipe" });
    const first = await (server.stdout as ReadableStream<Uint8Array>).getReader().read();
    port = Number(new TextDecoder().decode(first.value));
  });
  afterEach(() => {
    for (const repo of repositories.splice(0)) repo.remove();
    published = {};
    rmSync(join(dir, "cache"), { recursive: true, force: true });
  });
  afterAll(() => {
    server.kill();
    rmSync(dir, { recursive: true, force: true });
  });

  type Deps = Record<string, string>;
  const manifest = (at: Tree, dependencies: Deps) => at.write("package.json", `${JSON.stringify({ name: "x", dependencies }, null, 2)}\n`);
  const install = (at: Tree) => execFileSync(process.execPath, ["install"], { cwd: at.work, stdio: "ignore" });
  /** Resolves every range again, as `bun update` does without touching package.json. */
  const relock = (at: Tree) => {
    rmSync(join(at.work, "bun.lock"));
    rmSync(join(at.work, "node_modules"), { recursive: true, force: true });
    rmSync(join(dir, "cache"), { recursive: true, force: true });
    install(at);
  };
  const run = (deps: Deps, ours: (at: Tree) => void, theirs: (at: Tree) => void) => {
    const repo = scratchRepo({
      base: (at) => {
        at.write(
          "bunfig.toml",
          `[install]\nregistry = "http://127.0.0.1:${port}/"\n[install.cache]\ndir = "${join(dir, "cache")}"\ndisableManifest = true\n`,
        );
        at.write(".gitignore", "node_modules\n");
        manifest(at, deps);
        install(at);
      },
      ours,
      theirs: (at) => {
        rmSync(join(at.work, "node_modules"), { recursive: true, force: true });
        theirs(at);
      },
    });
    repositories.push(repo);
    const before = repo.branch();
    const result = merge(repo.work);
    const lock = repo.show("bun.lock");
    return { result, moved: repo.branch() !== before, resolved: [...lock.matchAll(/\["([a-z]+@[\d.]+)"/g)].map((m) => m[1]).sort() };
  };
  /** main gains a dependency, which lands beside the PR's line in the lockfile. */
  const addB = (deps: Deps) => (at: Tree) => {
    manifest(at, { ...deps, b: "^1.0.0" });
    install(at);
  };

  test.each<[string, () => { deps: Deps; ours: (at: Tree) => void; kept: string[] }]>([
    [
      "a direct update only the lockfile records",
      () => {
        publish("a", "1.0.0");
        const deps = { a: "^1.0.0" };
        return { deps, kept: ["a@1.1.0"], ours: (at) => (publish("a", "1.1.0"), relock(at)) };
      },
    ],
    [
      "a transitive update",
      () => {
        publish("c", "1.0.0");
        publish("a", "1.0.0", { c: "^1.0.0" });
        const deps = { a: "^1.0.0" };
        return { deps, kept: ["a@1.0.0", "c@1.1.0"], ours: (at) => (publish("c", "1.1.0"), relock(at)) };
      },
    ],
    [
      "a range change main's resolution still satisfies",
      () => {
        publish("a", "1.0.0");
        return {
          deps: { a: "^1.0.0" },
          kept: ["a@1.1.0"],
          ours: (at) => {
            publish("a", "1.1.0");
            manifest(at, { a: ">=1.0.0" });
            relock(at);
          },
        };
      },
    ],
    [
      "a new dependency that has had a release since the PR locked it",
      () => {
        publish("a", "1.0.0");
        publish("d", "1.0.0");
        return {
          deps: { a: "^1.0.0" },
          kept: ["a@1.0.0", "d@1.0.0"],
          ours: (at) => {
            manifest(at, { a: "^1.0.0", d: "^1.0.0" });
            install(at);
            publish("d", "1.1.0");
          },
        };
      },
    ],
  ])("leaves %s, and the branch keeps its resolutions", (_what, set) => {
    publish("b", "1.0.0");
    const { deps, ours, kept } = set();
    const { result, moved, resolved } = run(deps, ours, addB(deps));
    expect(result).toMatchObject({ outcome: "left", left: ["bun.lock"] });
    expect(moved).toBe(false);
    expect(resolved).toEqual(kept);
  });

  test("pushes when main's update only the lockfile records survives beside the PR's new dependency", () => {
    publish("a", "1.0.0");
    publish("d", "1.0.0");
    const deps = { a: "^1.0.0" };
    const ours = (at: Tree) => {
      manifest(at, { ...deps, d: "^1.0.0" });
      install(at);
    };
    const { result, resolved } = run(deps, ours, (at) => {
      publish("a", "1.1.0");
      relock(at);
    });
    expect(result).toMatchObject({ outcome: "pushed" });
    expect(resolved).toEqual(["a@1.1.0", "d@1.0.0"]);
  });

  test("pushes when both sides' new dependencies keep the versions each locked", () => {
    publish("a", "1.0.0");
    publish("b", "1.0.0");
    publish("d", "1.0.0");
    const deps = { a: "^1.0.0" };
    const ours = (at: Tree) => {
      manifest(at, { ...deps, d: "^1.0.0" });
      install(at);
    };
    const { result, moved, resolved } = run(deps, ours, addB(deps));
    expect(result).toMatchObject({ outcome: "pushed", resolved: expect.arrayContaining(["bun.lock", "package.json"]) });
    expect(moved).toBe(true);
    expect(resolved).toEqual(["a@1.0.0", "b@1.0.0", "d@1.0.0"]);
  });
});

describe("lockProblem", () => {
  const lock = (packages: Record<string, string>, extra: Record<string, unknown> = {}) =>
    // Trailing commas, as bun writes them.
    `{ "lockfileVersion": 1, ${Object.entries(extra)
      .map(([k, v]) => `"${k}": ${JSON.stringify(v)},`)
      .join("")} "packages": {${Object.entries(packages)
      .map(([path, version]) => `\n    "${path}": ["${path.split("/").pop()}@${version}", "", {}, "sha-${version}"],`)
      .join("")}\n  }, }`;
  const base = lock({ a: "1", "x/a": "1", b: "1" });

  test("accepts the three-way merge, whatever order its keys are in", () => {
    const ours = lock({ a: "2", "x/a": "1", b: "1" });
    const theirs = lock({ a: "1", "x/a": "1", b: "1", c: "1" });
    expect(lockProblem(base, ours, theirs, lock({ c: "1", b: "1", "x/a": "1", a: "2" }))).toBeNull();
  });

  test.each([
    ["the PR's update is gone", { a: "2", "x/a": "1", b: "1" }, { a: "1", "x/a": "1", b: "2" }, { a: "1", "x/a": "1", b: "2" }],
    ["main's update is gone", { a: "2", "x/a": "1", b: "1" }, { a: "1", "x/a": "1", b: "2" }, { a: "2", "x/a": "1", b: "1" }],
    ["a nested path lost its update", { a: "1", "x/a": "2", b: "1" }, { a: "1", "x/a": "1", b: "1" }, { a: "1", "x/a": "1", b: "1" }],
    ["a path neither changed moved", { a: "1", "x/a": "1", b: "1" }, { a: "1", "x/a": "1", b: "1" }, { a: "1", "x/a": "1", b: "2" }],
    ["a removed path came back", { a: "1", b: "1" }, { a: "1", "x/a": "1", b: "1" }, { a: "1", "x/a": "1", b: "1" }],
    ["a new path appeared", { a: "1", "x/a": "1", b: "1" }, { a: "1", "x/a": "1", b: "1" }, { a: "1", "x/a": "1", b: "1", z: "1" }],
    ["both changed one path two ways", { a: "2", "x/a": "1", b: "1" }, { a: "3", "x/a": "1", b: "1" }, { a: "3", "x/a": "1", b: "1" }],
  ])("refuses when %s", (_what, ours, theirs, regenerated) => {
    expect(lockProblem(base, lock(ours), lock(theirs), lock(regenerated))).toEqual(expect.any(String));
  });

  test("covers the sections beside packages", () => {
    const overridden = lock({ a: "1", "x/a": "1", b: "1" }, { overrides: { a: "1" } });
    expect(lockProblem(base, overridden, base, base)).toEqual(expect.any(String));
  });
});
