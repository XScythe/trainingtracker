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
  for (const workflow of WAITING_WORKFLOWS) t3(["signal", "null", "--workflow", workflow, "--channel", "tt-resume"]);
  console.log("factory resumed");
} else if (mode === "status") {
  console.log(t3(["store", "list", KEY]) || `${KEY} not set (running)`);
} else {
  console.error("usage: bun factory/scripts/pause.ts on|off|status");
  process.exit(1);
}
