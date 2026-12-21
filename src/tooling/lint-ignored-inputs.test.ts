import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { quickChecks } from "../../scripts/check";

const root = path.join(__dirname, "..", "..");

// Files that match the lintable extensions but that .oxlintrc.json ignores (`bun lint` reads it). A batch holding only these must not fail.
const ignoredOnly = ["drizzle/migrations.js"];

const run = (command: string[]) => spawnSync(command[0], command.slice(1), { cwd: root, encoding: "utf8" });

describe("lint commands given only lint-ignored files", () => {
  it("quick lint passes", () => {
    const lint = quickChecks(ignoredOnly).find((c) => c.name === "lint");
    expect(lint).toBeDefined();
    const r = run(lint!.command);
    expect(r.stdout + r.stderr).not.toContain("No files found");
    expect(r.status).toBe(0);
  }, 60_000);

  it("staged lint in lefthook.yml passes", () => {
    const yml = readFileSync(path.join(root, "lefthook.yml"), "utf8");
    const cmd = /name: lint staged\n(?:.*\n)*?\s+run: (.*--staged.*)/.exec(yml)?.[1];
    expect(cmd).toBeDefined();
    // A scratch repository with the real config, holding only ignored files staged.
    const dir = mkdtempSync(path.join(tmpdir(), "staged-lint-"));
    try {
      const inDir = (command: string[]) => spawnSync(command[0], command.slice(1), { cwd: dir, encoding: "utf8" });
      expect(inDir(["git", "init", "-q"]).status).toBe(0);
      copyFileSync(path.join(root, ".oxlintrc.json"), path.join(dir, ".oxlintrc.json"));
      symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"));
      writeFileSync(path.join(dir, "package.json"), "{}\n");
      for (const file of ignoredOnly) {
        mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
        writeFileSync(path.join(dir, file), "export const a = 1\n");
      }
      expect(inDir(["git", "add", ...ignoredOnly]).status).toBe(0);
      const r = inDir(["bash", "-c", cmd!]);
      expect(r.stdout + r.stderr).not.toContain("error");
      expect(r.status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("ESLint removal", () => {
  it("is not resolved to a real package in bun.lock", () => {
    const lock = readFileSync(path.join(root, "bun.lock"), "utf8");
    expect(lock).toMatch(/"eslint-plugin-react-hooks\/eslint": \["eslint@file:tooling\/eslint-stub"/);
    expect(lock).not.toMatch(/"eslint@\d/);
    expect(lock).not.toContain('"typescript-eslint"');
  });
});
