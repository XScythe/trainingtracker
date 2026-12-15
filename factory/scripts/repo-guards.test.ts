import { describe, expect, spyOn, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkEnv } from "../../scripts/check";
import { checkPersonalData, checkSizes, runGuards } from "./repo-guards";

const none = { sizeAllowlist: [] };
const limits = { maxFileBytes: 100, maxAssetsBytes: 150 };
const cleanEnv = () => checkEnv();

describe("size guard", () => {
  test("fails on a file over the limit", () => {
    expect(checkSizes([{ path: "big.bin", bytes: 101 }], none, limits)).toHaveLength(1);
  });
  test("passes an allowlisted file with a reason, fails without one", () => {
    const f = [{ path: "big.bin", bytes: 101 }];
    expect(checkSizes(f, { sizeAllowlist: [{ path: "big.bin", reason: "dataset" }] }, limits)).toEqual([]);
    expect(checkSizes(f, { sizeAllowlist: [{ path: "big.bin", reason: " " }] }, limits).length).toBeGreaterThan(0);
  });
  test("fails when assets/ exceeds its budget", () => {
    const f = [
      { path: "assets/a.png", bytes: 80 },
      { path: "assets/b.png", bytes: 80 },
    ];
    expect(checkSizes(f, none, limits)).toHaveLength(1);
  });
});

describe("personal data guard", () => {
  test("fails on spreadsheets and csv outside fixtures", () => {
    for (const p of ["lyfta.xlsx", "a/old.xls", "data/sets.csv"]) expect(checkPersonalData([{ path: p, bytes: 1 }])).toHaveLength(1);
  });
  test("fails on Backup-shaped JSON outside fixtures", () => {
    const f = { path: "my.json", bytes: 1, text: () => '{"backupVersion":1,"setLogs":[]}' };
    expect(checkPersonalData([f])).toHaveLength(1);
  });
  test("requires fixtures to be marked synthetic", () => {
    expect(checkPersonalData([{ path: "tests/fixtures/lyfta.csv", bytes: 1 }])).toHaveLength(1);
    expect(checkPersonalData([{ path: "tests/fixtures/synthetic-lyfta.csv", bytes: 1 }])).toEqual([]);
  });
  test("ignores ordinary json", () => {
    expect(checkPersonalData([{ path: "a.json", bytes: 1, text: () => '{"name":"x"}' }])).toEqual([]);
  });
});

describe("guards read what Git would commit", () => {
  const repo = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "guards-"));
    const git = (...a: string[]) => execFileSync("git", ["-C", root, ...a], { encoding: "utf8", env: cleanEnv() });
    git("init", "-q");
    git("config", "user.email", "t@t");
    git("config", "user.name", "t");
    const write = (p: string, c: string | Buffer) => {
      fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
      fs.writeFileSync(path.join(root, p), c);
    };
    return { root, git, write };
  };
  const backup = '{"backupVersion":1,"setLogs":[]}';

  test("staged oversized blob fails even when the working copy was shrunk", () => {
    const { root, git, write } = repo();
    write("big.bin", Buffer.alloc(1_000_001));
    git("add", "big.bin");
    write("big.bin", "small");
    expect(runGuards(root).some((p) => p.startsWith("big.bin"))).toBe(true);
  });
  test("staged assets over budget fail after working copies shrink", () => {
    const { root, git, write } = repo();
    for (let i = 0; i < 33; i++) write(`assets/x${i}.bin`, Buffer.alloc(990_000));
    git("add", "assets");
    for (let i = 0; i < 33; i++) write(`assets/x${i}.bin`, "s");
    expect(runGuards(root).some((p) => p.startsWith("assets/ is"))).toBe(true);
  });
  test("staged Backup fails after the working copy is replaced", () => {
    const { root, git, write } = repo();
    write("notes.json", backup);
    git("add", "notes.json");
    write("notes.json", "{}");
    expect(runGuards(root).some((p) => p.startsWith("notes.json"))).toBe(true);
  });
  test("staged allowlist is the one that applies", () => {
    const { root, git, write } = repo();
    write("big.bin", Buffer.alloc(1_000_001));
    write("factory/repo-guards.json", JSON.stringify({ sizeAllowlist: [{ path: "big.bin", reason: "dataset" }] }));
    git("add", ".");
    expect(runGuards(root)).toEqual([]);
    write("factory/repo-guards.json", JSON.stringify({ sizeAllowlist: [] }));
    expect(runGuards(root)).toEqual([]);
  });
  test("untracked export fails", () => {
    const { root, write } = repo();
    write("data.csv", "a");
    expect(runGuards(root)).toHaveLength(1);
  });
  test("Git-quoted names and any extension case are checked", () => {
    const { root, git, write } = repo();
    const names = ["Activities – März.csv", "Export.XLSX", "old.Xls", "Data.CSV"];
    for (const n of names) write(n, "a");
    write("Backup.JSON", backup);
    write("Backup.Json", backup);
    git("add", ".");
    const problems = runGuards(root);
    for (const n of [...names, "Backup.JSON", "Backup.Json"]) expect(problems.some((p) => p.startsWith(n))).toBe(true);
  });
  test("a working-copy allowlist missing from the index does not authorize a staged blob", () => {
    const { root, git, write } = repo();
    write("big.bin", Buffer.alloc(1_000_001));
    write("factory/repo-guards.json", JSON.stringify({ sizeAllowlist: [{ path: "big.bin", reason: "dataset" }] }));
    git("add", ".");
    git("rm", "-q", "--cached", "factory/repo-guards.json");
    expect(runGuards(root).some((p) => p.startsWith("big.bin"))).toBe(true);
  });
  test("staged-only mode ignores unrelated working files", () => {
    const { root, git, write } = repo();
    write("harmless.txt", "ok");
    git("add", "harmless.txt");
    write("Activities – März.csv", "a");
    expect(runGuards(root, true)).toEqual([]);
    expect(runGuards(root)).toHaveLength(1);
  });
  test("pre-commit CLI ignores an invalid unstaged working-copy allowlist", () => {
    const { root, git, write } = repo();
    write("factory/repo-guards.json", JSON.stringify({ sizeAllowlist: [] }));
    git("add", ".");
    git("commit", "-qm", "init");
    write("harmless.txt", "ok");
    git("add", "harmless.txt");
    write("factory/repo-guards.json", "{");
    const script = path.resolve(__dirname, "repo-guards.ts");
    const run = (...a: string[]) => spawnSync("bun", [script, ...a], { cwd: root, encoding: "utf8", env: cleanEnv() });
    expect(run("--staged").status).toBe(0);
    expect(run().status).not.toBe(0);
    // Two bun processes: well past the default 5 s on a host running the rest of the check.
  }, 60_000);
  test("staged-only mode never touches unstaged or untracked paths", () => {
    const { root, git, write } = repo();
    write("harmless.txt", "ok");
    git("add", "harmless.txt");
    write("autosave.tmp", "x");
    const stat = spyOn(fs, "statSync");
    const exists = spyOn(fs, "existsSync");
    try {
      expect(runGuards(root, true)).toEqual([]);
      const touched = [...stat.mock.calls, ...exists.mock.calls].map((c) => String(c[0]));
      expect(touched.some((p) => p.includes("autosave.tmp"))).toBe(false);
    } finally {
      stat.mockRestore();
      exists.mockRestore();
    }
  });
  test("inherited repository-selecting Git variables do not reach the temporary repos", () => {
    const outer = fs.mkdtempSync(path.join(os.tmpdir(), "outer-"));
    const clean = { ...cleanEnv(), GIT_AUTHOR_NAME: "o", GIT_AUTHOR_EMAIL: "o@o", GIT_COMMITTER_NAME: "o", GIT_COMMITTER_EMAIL: "o@o" };
    const og = (...a: string[]) => execFileSync("git", ["-C", outer, ...a], { encoding: "utf8", env: clean });
    og("init", "-q");
    fs.writeFileSync(path.join(outer, "o.txt"), "o");
    og("add", "o.txt");
    og("commit", "-qm", "outer");
    fs.writeFileSync(path.join(outer, "staged.txt"), "s");
    og("add", "staged.txt");
    const snap = () => [og("rev-parse", "HEAD"), og("ls-files", "--stage"), fs.readFileSync(path.join(outer, ".git/config"), "utf8")];
    const before = snap();
    const saved = { ...process.env };
    Object.assign(process.env, { GIT_DIR: path.join(outer, ".git"), GIT_WORK_TREE: outer, GIT_INDEX_FILE: path.join(outer, ".git/index") });
    try {
      const { root, git, write } = repo();
      write("harmless.txt", "ok");
      git("add", "harmless.txt");
      git("commit", "-qm", "init");
      write("more.txt", "m");
      git("add", "more.txt");
      expect(runGuards(root, true)).toEqual([]);
      const script = path.resolve(__dirname, "repo-guards.ts");
      const cli = spawnSync("bun", [script, "--staged"], { cwd: root, encoding: "utf8", env: cleanEnv() });
      expect(cli.status).toBe(0);
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      Object.assign(process.env, saved);
    }
    expect(snap()).toEqual(before);
  });
});
