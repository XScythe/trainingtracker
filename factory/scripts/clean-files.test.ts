import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanFiles } from "../../scripts/clean-files";
import { checkTestInternals } from "./test-internals";

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "tt-clean-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const open = (rules = "rules", extra: Record<string, string> = {}) => cleanFiles("g", [rules], { TT_CHECK_CACHE_DIR: dir, ...extra });

test("a later run knows a clean file by its path and content, under the same rules", () => {
  open()?.add("a.ts", "text");
  expect(open()?.has("a.ts", "text")).toBe(true);
  expect(open()?.has("a.ts", "text, edited")).toBe(false);
  expect(open()?.has("b.ts", "text")).toBe(false);
  expect(open("new rules")?.has("a.ts", "text")).toBe(false);
});

test("nothing is remembered in CI, or with the cache off", () => {
  expect(open("rules", { CI: "true" })).toBeUndefined();
  expect(open("rules", { TT_CHECK_NO_CACHE: "1" })).toBeUndefined();
});

test("a file with a problem is reported by every run, and a clean one is read once", () => {
  const bad = { path: "src/a.test.tsx", text: () => "expect(view.props.children).toBe(1);" };
  const good = { path: "src/b.test.tsx", text: () => "expect(1).toBe(1);" };
  const first = checkTestInternals([bad, good], {}, open());
  expect(first).toHaveLength(1);
  expect(checkTestInternals([bad, good], {}, open())).toEqual(first);
  expect(open()?.has(good.path, good.text())).toBe(true);
  expect(open()?.has(bad.path, bad.text())).toBe(false);
});
