import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";

const root = path.resolve(__dirname, "../..");
const knipBin = path.join(root, "node_modules/.bin/knip");

const runKnip = (files: Record<string, string>, dependencies: Record<string, string> = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "knip-gate-"));
  fs.copyFileSync(path.join(root, "knip.jsonc"), path.join(dir, "knip.jsonc"));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "fixture", private: true, dependencies }));
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
  const r = spawnSync(knipBin, ["--reporter", "json"], { cwd: dir, encoding: "utf8" });
  fs.rmSync(dir, { recursive: true, force: true });
  return { code: r.status, out: r.stdout };
};

describe("knip gate", () => {
  test("a clean fixture passes", () => {
    expect(runKnip({ "scripts/tool.ts": "console.log(1);\n" }).code).toBe(0);
  });

  test.each(["scripts/tool.ts", "factory/scripts/tool.ts", "tests/a.test.ts"])("an unused export in entry file %s fails", (file) => {
    const r = runKnip({ [file]: "export const dead = 1;\n" });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("dead");
  });

  test("an unused export in a reachable file fails", () => {
    const r = runKnip({ "scripts/tool.ts": 'import { used } from "../src/lib";\nconsole.log(used);\n', "src/lib.ts": "export const used = 1;\nexport const dead = 2;\n" });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("dead");
  });

  test("an unused dependency fails", () => {
    const r = runKnip({ "scripts/tool.ts": "console.log(1);\n" }, { "left-pad": "1.3.0" });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("left-pad");
  });

  test("expo-router default exports in app/ stay allowed", () => {
    expect(runKnip({ "app/index.tsx": "export default function Home() { return null; }\n" }).code).toBe(0);
  });
});
