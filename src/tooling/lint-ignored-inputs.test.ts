import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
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
    const cmd = /name: lint staged\n(?:.*\n)*?\s+run: (.*\{staged_files\}.*)/.exec(yml)?.[1];
    expect(cmd).toBeDefined();
    const r = run(["bash", "-c", cmd!.replace("{staged_files}", ignoredOnly.join(" "))]);
    expect(r.status).toBe(0);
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
