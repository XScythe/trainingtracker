// Pauses or resumes the whole factory without touching the repo.
// Usage: bun factory/scripts/pause.ts on|off|status
// While paused: dispatch starts no tickets, the nightly job does nothing, and review runs wait at their start.
// Agents already running finish their current step; cancel their runs (`t3 workflow cancel <run>`) to stop them now.
const KEY = "tt/paused";
const WAITING_WORKFLOWS = ["tt-review", "tt-rereview"];

const t3 = (args: string[]) => {
  const result = Bun.spawnSync(["t3", "workflow", ...args], { stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`t3 workflow ${args.join(" ")}: ${result.stderr.toString().trim()}`);
  return result.stdout.toString().trim();
};

const mode = process.argv[2];
if (mode === "on") {
  t3(["store", "set", KEY, "true"]);
  console.log("factory paused");
} else if (mode === "off") {
  t3(["store", "set", KEY, "false"]);
  // One signal wakes one waiter, so send one per live review run. Running runs count too: one may have read the
  // flag as true and not yet opened its wait, and the buffered signal wakes it. A spurious wake only re-checks the flag.
  // Snapshot running before waiting: a run moving running to waiting between the two snapshots is then caught in the
  // second, and a run moving waiting to running has already woken, so no run can fall in neither.
  for (const status of ["running", "waiting"]) {
    const live = JSON.parse(t3(["list", "--status", status, "--json"])) as { workflow: string }[];
    for (const run of live) {
      if (!WAITING_WORKFLOWS.includes(run.workflow)) continue;
      t3(["signal", "null", "--workflow", run.workflow, "--channel", "tt-resume"]);
    }
  }
  // Dispatch is started by events now, with only an hourly backstop: resuming is one, so tickets start right away.
  t3(["start", "tt-dispatch", "--key", `resume/${Date.now()}`, "--input", JSON.stringify({ scheduledAt: new Date().toISOString() })]);
  console.log("factory resumed");
} else if (mode === "status") {
  console.log(t3(["store", "list", KEY]) || `${KEY} not set (running)`);
} else {
  console.error("usage: bun factory/scripts/pause.ts on|off|status");
  process.exit(1);
}
