// test-inputs: scripts/ci/redate-export.py tests/fixtures
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseLyftaExport } from "../domain/lyfta";

const root = path.join(__dirname, "..", "..");
const source = path.join(root, "tests", "fixtures", "synthetic-lyfta-export.xlsx");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "redate-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const dayOf = (time: number) => new Date(time).toDateString();
const daysAgo = (days: number) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).toDateString();
};

describe("the export the emulator is given for a trained last week", () => {
  const out = path.join(dir, "synthetic-lyfta-last-week.xlsx");
  const run = spawnSync("python3", ["-I", path.join(root, "scripts/ci/redate-export.py"), source, out], { encoding: "utf8" });
  const parse = (file: string) => parseLyftaExport(new Uint8Array(fs.readFileSync(file))).sessions;

  it("has its newest Session seven days ago, and the others as far before it as they were", () => {
    expect(run.stderr).toBe("");
    expect(parse(out).map((s) => dayOf(s.startedAt))).toEqual([daysAgo(11), daysAgo(9), daysAgo(7)]);
  });

  it("changes nothing but the dates", () => {
    const undated = (file: string) => parse(file).map(({ title, rows }) => ({ title, rows }));
    expect(undated(out)).toEqual(undated(source));
  });
});
