import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "bun:test";

const root = path.resolve(__dirname, "../..");

test("generated coverage output is untracked and ignored", () => {
  const tracked = execFileSync("git", ["ls-files", "coverage"], { cwd: root, encoding: "utf8" });
  expect(tracked.trim()).toBe("");
  const ignored = execFileSync("git", ["check-ignore", "coverage/lcov.info"], { cwd: root, encoding: "utf8" });
  expect(ignored.trim()).toBe("coverage/lcov.info");
});
