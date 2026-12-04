import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { measureExport, summarize } from "./export-size";

const out = fs.mkdtempSync(path.join(os.tmpdir(), "expo-export-"));
try {
  const r = spawnSync("bun", ["run", "expo", "export", "--platform", "android", "--output-dir", out], {
    encoding: "utf8",
    env: { ...process.env, CI: "1" },
  });
  if (r.status !== 0) {
    console.error(r.stdout + r.stderr);
    process.exit(1);
  }
  console.log(["android bundle ok", ...summarize(measureExport(out))].join("\n"));
} finally {
  fs.rmSync(out, { recursive: true, force: true });
}
