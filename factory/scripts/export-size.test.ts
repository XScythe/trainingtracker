import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "bun:test";
import { measureExport, summarize } from "../../scripts/export-size";

test("sums every exported bundle and distinct asset path", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "export-size-"));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.mkdirSync(path.join(dir, "js"));
  fs.writeFileSync(path.join(dir, "js/entry.hbc"), "x".repeat(1000));
  const names = ["a", "b", "c", "d", "e"];
  for (const [i, n] of names.entries()) fs.writeFileSync(path.join(dir, "assets", n), "y".repeat(10 * (i + 1)));
  const assets = [...names, "a"].map((n) => ({ path: `assets/${n}`, ext: "png" }));
  fs.writeFileSync(path.join(dir, "metadata.json"), JSON.stringify({ fileMetadata: { android: { bundle: "js/entry.hbc", assets } } }));
  const size = measureExport(dir);
  expect(size).toEqual({ bundleBytes: 1000, bundles: 1, assetBytes: 150, assets: 5 });
  expect(summarize(size)).toEqual([
    "summary: android bundle 1,000 bytes (1 bundle)",
    "summary: android assets 150 bytes across 5 distinct assets",
  ]);
});
