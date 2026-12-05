// Deploys the root checkout's workflow file to T3 and proves it loaded.
// Usage: bun factory/scripts/deploy.ts [--no-dispatch]
// Re-links ~/.t3/workflows (remove, wait, link: T3 skips a plain re-link of text it has already read), waits for T3
// to register every version the file defines, then starts a dispatch (a reload resets its 10-minute timer).
// On failure it opens a `ready-for-human` issue, so an unattended deploy (the nightly) cannot fail silently.
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DEPLOYED_STAMP, factoryDir, readConfig } from "./lib";
import { loadWorkflowFile } from "./workflow-load";

// Always the root checkout: T3 resolves the link once per process, so pointing it anywhere else never reloads.
const FILE = join(readConfig().project, "factory", "workflows", "trainingtracker-factory.ts");
const LINK = join(homedir(), ".t3", "workflows", "trainingtracker-factory.ts");
// T3 rotates its trace log every few minutes, so read it right after the reload, newest file first.
const TRACES = ["server.trace.ndjson", "server.trace.ndjson.1"].map((name) => join(homedir(), ".t3", "userdata", "logs", name));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The workflows T3 reported in its newest "Workflows registered" event after `sinceMs`, or null. */
function lastRegistered(sinceMs: number): string[] | null {
  for (const trace of TRACES) {
    if (!existsSync(trace)) continue;
    const lines = readFileSync(trace, "utf8").split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (!line?.includes("Workflows registered")) continue;
      const span = JSON.parse(line) as { startTimeUnixNano: string; events: { name: string }[] };
      if (Number(BigInt(span.startTimeUnixNano) / 1_000_000n) < sinceMs) return null;
      for (const event of span.events) {
        const match = /"workflows":\s*(\[[^\]]*\])/.exec(event.name);
        if (match) return JSON.parse(match[1]) as string[];
      }
    }
  }
  return null;
}

const expected = (await loadWorkflowFile(FILE)).map((w) => `${w.name}@${w.version}`).sort();
const missing = (registered: string[]) => expected.filter((tag) => !registered.includes(tag));

const started = Date.now();
rmSync(LINK, { force: true });
await sleep(6000);
symlinkSync(FILE, LINK);
let registered: string[] | null = null;
for (let waited = 0; waited < 60_000 && registered === null; waited += 2000) {
  await sleep(2000);
  registered = lastRegistered(started);
}
const gap = registered === null ? expected : missing(registered);
if (gap.length > 0) {
  const message = `T3 did not register ${gap.join(", ")} after re-linking the workflow file. See the Workflows page for the load error, fix it, then run \`bun factory/scripts/deploy.ts\`.`;
  console.error(`deploy failed: ${message}`);
  const title = "Factory deploy failed";
  const open = Bun.spawnSync(
    ["gh", "issue", "list", "--state", "open", "--search", `${title} in:title`, "--json", "number", "--jq", "length"],
    { cwd: factoryDir, stdout: "pipe" },
  )
    .stdout.toString()
    .trim();
  if (open === "0")
    Bun.spawnSync(["gh", "issue", "create", "--title", title, "--label", "ready-for-human", "--body", message], { cwd: factoryDir });
  process.exit(1);
}
console.log(`deployed: ${expected.length} versions registered`);
// status.ts compares this with the root checkout to tell whether T3 runs the workflow file on main.
const blob = Bun.spawnSync(["git", "hash-object", FILE], { stdout: "pipe" }).stdout.toString().trim();
writeFileSync(DEPLOYED_STAMP, JSON.stringify({ blob, at: new Date().toISOString(), versions: expected }, null, 2));

if (!process.argv.includes("--no-dispatch")) {
  const at = new Date().toISOString();
  Bun.spawnSync(["t3", "workflow", "start", "tt-dispatch", "--key", `deploy/${at}`, "--input", JSON.stringify({ scheduledAt: at })]);
  console.log("dispatch started");
}
