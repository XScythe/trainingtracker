import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { quickChecks } from "../../scripts/check";

const root = path.join(__dirname, "..", "..");

// Files that match the lintable extensions but that .oxlintrc.json ignores (`bun lint` reads it). A batch holding only these must not fail.
const ignoredOnly = ["drizzle/migrations.js"];

/**
 * Runs `command` in a scratch repository with the real lint config and script, one commit, and then only the ignored
 * files written, and staged when `stage`.
 */
const inScratchRepo = (command: string[], stage: boolean) => {
  const dir = mkdtempSync(path.join(tmpdir(), "ignored-lint-"));
  try {
    const inDir = (cmd: string[]) => spawnSync(cmd[0], cmd.slice(1), { cwd: dir, encoding: "utf8" });
    const git = (...args: string[]) => expect(inDir(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args]).status).toBe(0);
    git("init", "-q");
    copyFileSync(path.join(root, ".oxlintrc.json"), path.join(dir, ".oxlintrc.json"));
    symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"));
    const { scripts } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { scripts: Record<string, string> };
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ scripts: { lint: scripts.lint } }));
    git("add", ".oxlintrc.json", "package.json");
    git("commit", "-qm", "base");
    for (const file of ignoredOnly) {
      mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
      writeFileSync(path.join(dir, file), "export const a = 1\n");
    }
    if (stage) git("add", ...ignoredOnly);
    return inDir(command);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe("lint commands given only lint-ignored files", () => {
  it("quick lint passes", () => {
    const lint = quickChecks(ignoredOnly, "HEAD").find((c) => c.name === "lint");
    expect(lint).toBeDefined();
    const r = inScratchRepo(lint!.command, false);
    expect(r.stdout + r.stderr).not.toContain("error");
    expect(r.status).toBe(0);
  }, 60_000);

  it("staged lint in lefthook.yml passes", () => {
    const yml = readFileSync(path.join(root, "lefthook.yml"), "utf8");
    const cmd = /name: lint staged\n(?:.*\n)*?\s+run: (.*--staged.*)/.exec(yml)?.[1];
    expect(cmd).toBeDefined();
    const r = inScratchRepo(["bash", "-c", cmd!], true);
    expect(r.stdout + r.stderr).not.toContain("error");
    expect(r.status).toBe(0);
  }, 60_000);
});

describe("ESLint removal", () => {
  it("is not resolved to a real package in bun.lock", () => {
    const lock = readFileSync(path.join(root, "bun.lock"), "utf8");
    expect(lock).not.toContain("eslint-plugin-react-hooks");
    expect(lock).not.toMatch(/"eslint@/);
    expect(lock).not.toContain('"typescript-eslint"');
  });
});
