// Is the factory running what main says? Prints the root checkout against origin/main, whether T3 runs the workflow
// file on main, and the workflow version and model of every open run's current agent.
// Usage: bun factory/scripts/status.ts
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEPLOYED_STAMP, print, readConfig } from "./lib";

const { project } = readConfig();
const WORKFLOW = "factory/workflows/trainingtracker-factory.ts";
const sh = (cmd: string[], cwd = project) => Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();

type Stamp = { blob: string; at: string };
type Run = { runId: string; workflow: string; version: number; title: string; status: string };
type RunDetail = { steps: { kind: string; status: string; threadId: string | null }[] };

/** Where the deployed workflow file stands against the root checkout and origin/main. */
export function deployState(stamp: Stamp | null, blobs: { checkout: string; main: string }): string {
  if (!stamp) return "unknown: no deploy stamp yet (run bun factory/scripts/deploy.ts)";
  if (stamp.blob === blobs.main) return `current (deployed ${stamp.at})`;
  if (stamp.blob === blobs.checkout) return `behind main: the root checkout needs a pull, then a deploy (deployed ${stamp.at})`;
  return `stale: deployed ${stamp.at} from a file that is neither the checkout's nor main's; run bun factory/scripts/deploy.ts`;
}

if (import.meta.main) {
  sh(["git", "fetch", "-q", "origin", "main"]);
  const stamp = existsSync(DEPLOYED_STAMP) ? (JSON.parse(readFileSync(DEPLOYED_STAMP, "utf8")) as Stamp) : null;
  const open = (JSON.parse(sh(["t3", "workflow", "list", "--json"]) || "[]") as Run[]).filter((r) =>
    ["running", "waiting", "paused"].includes(r.status),
  );
  const runs = open.map((r) => {
    const detail = JSON.parse(sh(["t3", "workflow", "show", r.runId, "--json"]) || '{"steps":[]}') as RunDetail;
    const agent = detail.steps.findLast((s) => s.kind === "agent" && s.threadId);
    const model = agent?.threadId
      ? ((JSON.parse(sh(["t3", "thread", "show", agent.threadId, "--json"]) || "{}") as { thread?: { model?: string } }).thread?.model ??
        null)
      : null;
    return { run: `${r.workflow}@${r.version}`, status: r.status, title: r.title, model };
  });
  print({
    checkout: {
      branch: sh(["git", "branch", "--show-current"]),
      clean: sh(["git", "status", "--porcelain"]) === "",
      behindMain: Number(sh(["git", "rev-list", "--count", "HEAD..origin/main"])),
    },
    workflowFile: deployState(stamp, {
      checkout: sh(["git", "hash-object", join(project, WORKFLOW)]),
      main: sh(["git", "rev-parse", `origin/main:${WORKFLOW}`]),
    }),
    runs,
  });
}
