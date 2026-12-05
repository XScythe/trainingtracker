// Brings the root checkout up to main after a merge (and at the nightly), then redeploys the workflow file if it changed.
// Usage: bun factory/scripts/sync.ts [--root <dir>]   (default: the root checkout from factory.json)
// Runs under the reconcile lock (lib.ts), so overlapping merges, the nightly and deploy.ts take turns instead of losing a
// pull to Git's own index lock. A pull that still fails exits 1: the workflow step fails, the run pauses, and
// `t3 workflow resume` runs it again. A root checkout someone is working in (dirty, or off main) is skipped, not failed.
import { join } from "node:path";
import { envWithoutLock, factoryDir, holdReconcileLock, readConfig } from "./lib";

holdReconcileLock();

const WORKFLOW = "factory/workflows/trainingtracker-factory.ts";
const rootArg = process.argv.indexOf("--root");
const root = rootArg > 0 ? process.argv[rootArg + 1] : readConfig().project;
const ATTEMPTS = Number(process.env.TT_SYNC_ATTEMPTS ?? 3);
const RETRY_MS = Number(process.env.TT_SYNC_RETRY_MS ?? 5000);
// deploy.ts reloads T3, which restarts the calling run's engine, so it runs detached, after this step has returned.
// It takes the reconcile lock itself, so it starts only once this sync has let go of it.
const DEPLOY = process.env.TT_DEPLOY_CMD ?? `sleep 20; '${process.execPath}' '${join(factoryDir, "scripts", "deploy.ts")}'`;

const git = (args: string[]) => {
  const result = Bun.spawnSync(["git", ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  return { ok: result.exitCode === 0, out: result.stdout.toString().trim(), err: result.stderr.toString().trim() };
};
const fail = (message: string): never => {
  console.error(`sync failed: ${message}`);
  process.exit(1);
};

const status = git(["status", "--porcelain"]);
const branch = git(["branch", "--show-current"]);
if (!status.ok || !branch.ok) fail(`cannot read the root checkout ${root}: ${status.err || branch.err}`);
if (status.out !== "" || branch.out !== "main") {
  console.log(`skipped: root checkout busy (${branch.out || "detached"}${status.out === "" ? "" : ", uncommitted changes"})`);
  process.exit(0);
}

const before = git(["rev-parse", `HEAD:${WORKFLOW}`]).out;
let pull = git(["pull", "--ff-only"]);
for (let attempt = 2; !pull.ok && attempt <= ATTEMPTS; attempt++) {
  await Bun.sleep(RETRY_MS);
  pull = git(["pull", "--ff-only"]);
}
if (!pull.ok) fail(`git pull --ff-only, ${ATTEMPTS} attempts: ${pull.err}`);

if (before === git(["rev-parse", `HEAD:${WORKFLOW}`]).out) {
  console.log("pulled; workflows unchanged");
} else {
  const log = join(process.env.HOME ?? "/tmp", ".t3", "tt-deploy.log");
  Bun.spawnSync(["sh", "-c", `setsid nohup sh -c "${DEPLOY.replace(/"/g, '\\"')}" > '${log}' 2>&1 < /dev/null &`], {
    cwd: root,
    env: envWithoutLock(),
  });
  console.log("pulled; deploy scheduled");
}
