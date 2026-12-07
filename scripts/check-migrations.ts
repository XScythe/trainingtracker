import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { migrationOrderProblems } from "./migration-order";
import { schemaDifferences, schemaFromJournal } from "./migration-schema";

const run = (...args: string[]) => spawnSync("bun", ["run", "drizzle-kit", ...args], { encoding: "utf8" });

class CheckFailure extends Error {}

const fail = (message: string, output = ""): never => {
  throw new CheckFailure(`${message}\n${output}`.trimEnd());
};

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), "drizzle-check-"));

const JOURNAL = "drizzle/meta/_journal.json";

/** The branch's migrations against origin/main's; skipped where origin/main is not fetched (a shallow clone). */
const checkOrder = () => {
  const onMain = spawnSync("git", ["show", `origin/main:${JOURNAL}`], { encoding: "utf8" });
  if (onMain.status !== 0) return;
  const problems = migrationOrderProblems(JSON.parse(onMain.stdout), JSON.parse(fs.readFileSync(JOURNAL, "utf8")));
  if (problems.length > 0) fail("The branch's migrations do not come after main's:", problems.join("\n"));
};

const main = () => {
  checkOrder();
  const consistency = run("check");
  if (consistency.status !== 0) fail("drizzle-kit check failed", consistency.stdout + consistency.stderr);

  const out = scratch();
  try {
    fs.cpSync("drizzle", out, { recursive: true });
    const generate = run("generate", "--dialect", "sqlite", "--driver", "expo", "--schema", "./src/data/schema.ts", "--out", out);
    if (generate.status !== 0) fail("drizzle-kit generate failed", generate.stdout + generate.stderr);
    const fresh = fs.readdirSync(out, { recursive: true }).map(String).sort();
    const committed = fs.readdirSync("drizzle", { recursive: true }).map(String).sort();
    if (fresh.join() !== committed.join()) {
      fail("The schema has changes without a committed migration. Run: bun run drizzle-kit generate");
    }
    const declaredOut = scratch();
    try {
      const declared = run("generate", "--dialect", "sqlite", "--driver", "expo", "--schema", "./src/data/schema.ts", "--out", declaredOut);
      if (declared.status !== 0) fail("drizzle-kit generate (declared schema) failed", declared.stdout + declared.stderr);
      let differences: string[] = [];
      try {
        differences = schemaDifferences(schemaFromJournal(declaredOut), schemaFromJournal("drizzle"));
      } catch (error) {
        fail(`could not apply the committed migrations: ${(error as Error).message}`);
      }
      if (differences.length > 0)
        fail("Applying the committed migration SQL does not produce the declared schema:", differences.join("\n"));
    } finally {
      fs.rmSync(declaredOut, { recursive: true, force: true });
    }
    console.log("schema and migrations agree");
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
};

try {
  main();
} catch (error) {
  if (!(error instanceof CheckFailure)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
