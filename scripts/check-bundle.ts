import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const out = fs.mkdtempSync(path.join(os.tmpdir(), "expo-export-"));
try {
  const r = spawnSync("bun", ["run", "expo", "export", "--platform", "android", "--output-dir", out], { encoding: "utf8", env: { ...process.env, CI: "1" } });
  const output = r.stdout + r.stderr;
  if (r.status !== 0) {
    console.error(output);
    process.exit(1);
  }
  const sizes = output.split("\n").filter((l) => /\(\d[\d.]*\s?[KMG]?B\)/.test(l) && /\.hbc|assets|bundles/.test(l));
  console.log(["android bundle ok", ...sizes.slice(-3)].join("\n"));
} finally {
  fs.rmSync(out, { recursive: true, force: true });
}
