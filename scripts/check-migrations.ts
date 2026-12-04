import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const run = (...args: string[]) => spawnSync("bun", ["run", "drizzle-kit", ...args], { encoding: "utf8" });

const fail = (message: string, output = "") => {
  console.error(`${message}\n${output}`.trimEnd());
  process.exit(1);
};

const consistency = run("check");
if (consistency.status !== 0) fail("drizzle-kit check failed", consistency.stdout + consistency.stderr);

const out = fs.mkdtempSync(path.join(process.cwd(), ".drizzle-check-"));
try {
  fs.cpSync("drizzle", out, { recursive: true });
  const generate = run("generate", "--dialect", "sqlite", "--driver", "expo", "--schema", "./src/data/schema.ts", "--out", path.relative(process.cwd(), out));
  if (generate.status !== 0) fail("drizzle-kit generate failed", generate.stdout + generate.stderr);
  const fresh = fs.readdirSync(out, { recursive: true }).map(String).sort();
  const committed = fs.readdirSync("drizzle", { recursive: true }).map(String).sort();
  if (fresh.join() !== committed.join()) {
    fail("The schema has changes without a committed migration. Run: bun run drizzle-kit generate");
  }
  console.log("schema and migrations agree");
} finally {
  fs.rmSync(out, { recursive: true, force: true });
}
