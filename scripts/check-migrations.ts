import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { schemaDifferences, schemaFromJournal } from "./migration-schema";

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
  const generate = run(
    "generate",
    "--dialect",
    "sqlite",
    "--driver",
    "expo",
    "--schema",
    "./src/data/schema.ts",
    "--out",
    path.relative(process.cwd(), out),
  );
  if (generate.status !== 0) fail("drizzle-kit generate failed", generate.stdout + generate.stderr);
  const fresh = fs.readdirSync(out, { recursive: true }).map(String).sort();
  const committed = fs.readdirSync("drizzle", { recursive: true }).map(String).sort();
  if (fresh.join() !== committed.join()) {
    fail("The schema has changes without a committed migration. Run: bun run drizzle-kit generate");
  }
  const declaredOut = fs.mkdtempSync(path.join(process.cwd(), ".drizzle-declared-"));
  try {
    const declared = run(
      "generate",
      "--dialect",
      "sqlite",
      "--driver",
      "expo",
      "--schema",
      "./src/data/schema.ts",
      "--out",
      path.relative(process.cwd(), declaredOut),
    );
    if (declared.status !== 0) fail("drizzle-kit generate (declared schema) failed", declared.stdout + declared.stderr);
    let differences: string[] = [];
    try {
      differences = schemaDifferences(schemaFromJournal(declaredOut), schemaFromJournal("drizzle"));
    } catch (error) {
      fail(`could not apply the committed migrations: ${(error as Error).message}`);
    }
    if (differences.length > 0) fail("Applying the committed migration SQL does not produce the declared schema:", differences.join("\n"));
  } finally {
    fs.rmSync(declaredOut, { recursive: true, force: true });
  }
  console.log("schema and migrations agree");
} finally {
  fs.rmSync(out, { recursive: true, force: true });
}
