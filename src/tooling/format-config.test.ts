import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const generated = ["assets/free-exercise-db/exercises.json", "assets/exercise-enrichment.json", "src/data/exerciseImages.ts"];
const fmt = (args: string[]) => spawnSync("bun", ["fmt", "--no-script", "--list-different", ...args], { cwd: root, encoding: "utf8" });

describe("bun fmt config", () => {
  it("skips generated and vendored files, even when passed explicitly like a hook does", () => {
    const result = fmt(["--no-error-on-unmatched-pattern", ...generated]);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("");
  });

  it("only skips them because of the ignore list: outside it they would be reformatted", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fmt-generated-"));
    for (const file of generated) fs.copyFileSync(path.join(root, file), path.join(dir, path.basename(file)));
    const result = spawnSync("bun", ["fmt", "--no-script", "--list-different", "--print-width=140", "."], { cwd: dir, encoding: "utf8" });
    expect(result.stdout.trim().split("\n").sort()).toEqual(generated.map((file) => path.basename(file)).sort());
  });
});
