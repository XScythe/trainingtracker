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
  // One signal wakes one waiter, so send one per run currently parked on the resume wait.
  const waiting = JSON.parse(t3(["list", "--status", "waiting", "--json"])) as { workflow: string; detail: string | null }[];
  for (const run of waiting) {
    if (!WAITING_WORKFLOWS.includes(run.workflow) || !/resume-\d+/.test(run.detail ?? "")) continue;
    t3(["signal", "null", "--workflow", run.workflow, "--channel", "tt-resume"]);
  }
  console.log("factory resumed");
} else if (mode === "status") {
  console.log(t3(["store", "list", KEY]) || `${KEY} not set (running)`);
} else {
  console.error("usage: bun factory/scripts/pause.ts on|off|status");
  process.exit(1);
}
