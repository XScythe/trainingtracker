import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { migrationOrderProblems } from "./migration-order";
import { schemaDifferences, schemaFromJournal } from "./migration-schema";

type Result = { status: number | null; output: string };

const drizzleKit = (...args: string[]): Promise<Result> =>
  new Promise((resolve) => {
    let output = "";
    const child = spawn("bun", ["run", "drizzle-kit", ...args]);
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (e) => resolve({ status: null, output: String(e) }));
    child.on("close", (status) => resolve({ status, output }));
  });

/** Writes what `src/data/schema.ts` declares beyond the migrations in `out` to it as a new migration. */
const generate = (out: string) =>
  drizzleKit("generate", "--dialect", "sqlite", "--driver", "expo", "--schema", "./src/data/schema.ts", "--out", out);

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

/** The schema the committed migrations make, applied as the app applies them: from the journal, by migrations.js. */
const committedSchema = (): string[] => {
  try {
    return schemaFromJournal("drizzle");
  } catch (error) {
    return fail(`could not apply the committed migrations: ${(error as Error).message}`);
  }
};

const main = async () => {
  // What needs no drizzle-kit first: each of its three runs below starts a process of about a second.
  checkOrder();
  const committed = committedSchema();
  const out = scratch();
  const declaredOut = scratch();
  try {
    fs.cpSync("drizzle", out, { recursive: true });
    const [consistency, pending, declared] = await Promise.all([drizzleKit("check"), generate(out), generate(declaredOut)]);
    if (consistency.status !== 0) fail("drizzle-kit check failed", consistency.output);
    if (pending.status !== 0) fail("drizzle-kit generate failed", pending.output);
    const files = (dir: string) => fs.readdirSync(dir, { recursive: true }).map(String).sort().join();
    if (files(out) !== files("drizzle")) fail("The schema has changes without a committed migration. Run: bun run drizzle-kit generate");
    if (declared.status !== 0) fail("drizzle-kit generate (declared schema) failed", declared.output);
    const differences = schemaDifferences(schemaFromJournal(declaredOut), committed);
    if (differences.length > 0) fail("Applying the committed migration SQL does not produce the declared schema:", differences.join("\n"));
    console.log("schema and migrations agree");
  } finally {
    for (const dir of [out, declaredOut]) fs.rmSync(dir, { recursive: true, force: true });
  }
};

try {
  await main();
} catch (error) {
  if (!(error instanceof CheckFailure)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
