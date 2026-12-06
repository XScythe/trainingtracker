// Stops factory agent threads that outlived their workflow run, then counts the implementer threads still live, so
// dispatch caps what actually runs and not only the runs it started.
// When an agent's turn is cut short (a spent usage limit), its workflow run fails and moves on, but T3 resumes the
// thread's turn later on its own: the agent works on, runs checks, and nothing reads its result. After one reset the
// host had six implementers against a cap of three, two full checks at once, and load 92.
// Prints {"live": <implementer threads owned by a live run>, "reaped": [...]}; any failed listing reaps nothing.
// Usage: bun factory/scripts/live-implementers.ts [--dry-run]
import { readdirSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { factoryDir, print, runIn } from "./lib";

/** The fields of a `t3 thread list --json` row this reads. */
export type ThreadRow = { threadId: string; title: string; status: string; createdAt: string; createdBy: string };
/** The fields of a `t3 workflow list --json` row this reads. */
export type RunRow = { runId: string; workflow: string; status: string };

const LIVE_THREAD = ["running", "starting", "waiting", "queued", "preparing"];
const ENDED_RUN = ["completed", "stopped", "skipped", "cancelled"];
const WORKTREES = join(homedir(), ".t3", "worktrees");
/** A thread this young may belong to a run that has not journaled it yet. */
export const GRACE_MS = 15 * 60 * 1000;

/** A live thread T3 made for a factory workflow's agent; a person's thread never matches. */
const isFactoryThread = (thread: ThreadRow) =>
  thread.createdBy === "system" &&
  thread.threadId.startsWith("workflow:") &&
  thread.title.startsWith("tt-") &&
  LIVE_THREAD.includes(thread.status);

/** Live factory threads no live run owns, older than the grace period. Paused and waiting runs still own theirs. */
export function orphanThreads(threads: readonly ThreadRow[], owned: ReadonlySet<string>, now: number): ThreadRow[] {
  return threads.filter(
    (thread) => isFactoryThread(thread) && !owned.has(thread.threadId) && now - Date.parse(thread.createdAt) > GRACE_MS,
  );
}

/** Implementer threads still live once the orphans are gone. */
export function liveImplementers(threads: readonly ThreadRow[], orphans: readonly ThreadRow[]): number {
  const gone = new Set(orphans.map((thread) => thread.threadId));
  return threads.filter((thread) => isFactoryThread(thread) && thread.title.startsWith("tt-implement") && !gone.has(thread.threadId))
    .length;
}

/** Runs that have not ended: they may still use their threads. */
export const liveRuns = (runs: readonly RunRow[]): RunRow[] =>
  runs.filter((run) => run.workflow.startsWith("tt-") && !ENDED_RUN.includes(run.status));

/** Thread ids a run's `t3 workflow show --json` mentions. */
export const threadIdsIn = (shown: string): string[] => [...new Set(shown.match(/workflow:[0-9a-f]{64}/g) ?? [])];

const t3Json = <T>(args: string[]): T | null => {
  const r = runIn(factoryDir, ["t3", ...args, "--json"]);
  if (!r.ok) return null;
  try {
    return JSON.parse(r.out) as T;
  } catch {
    return null;
  }
};

/** Processes whose working directory is `dir` or inside it. */
function pidsIn(dir: string): number[] {
  return readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name) && Number(name) !== process.pid)
    .filter((pid) => {
      try {
        const cwd = readlinkSync(`/proc/${pid}/cwd`);
        return cwd === dir || cwd.startsWith(`${dir}/`);
      } catch {
        return false;
      }
    })
    .map(Number);
}

const signal = (pids: number[], sig: NodeJS.Signals) => {
  for (const pid of pids) {
    try {
      process.kill(pid, sig);
    } catch {
      // already gone
    }
  }
};

/** Stops the agent and its checks: TERM, then KILL whatever is left after five seconds. */
async function stopIn(dir: string): Promise<number> {
  const pids = pidsIn(dir);
  signal(pids, "SIGTERM");
  if (pids.length > 0) await Bun.sleep(5000);
  signal(pidsIn(dir), "SIGKILL");
  return pids.length;
}

if (import.meta.main) {
  const dryRun = process.argv.includes("--dry-run");
  const threads = t3Json<ThreadRow[]>(["thread", "list"]);
  const runs = t3Json<RunRow[]>(["workflow", "list"]);
  if (threads === null || runs === null) {
    console.error("live-implementers: t3 thread or workflow list failed, so nothing is reaped or counted");
    print({ live: 0, reaped: [] });
    process.exit(0);
  }
  const owned = new Set<string>();
  let complete = true;
  for (const run of liveRuns(runs)) {
    const shown = runIn(factoryDir, ["t3", "workflow", "show", run.runId, "--json"]);
    if (!shown.ok) complete = false;
    for (const id of threadIdsIn(shown.out)) owned.add(id);
  }
  // A run whose threads could not be read might own any of them: reap nothing rather than a live run's agent.
  const orphans = complete ? orphanThreads(threads, owned, Date.now()) : [];
  if (!complete) console.error("live-implementers: a live run could not be read, so nothing is reaped");
  const reaped: { threadId: string; title: string; worktree: string; processes: number }[] = [];
  for (const orphan of orphans) {
    const shown = t3Json<{ thread: { worktreePath?: string | null } }>(["thread", "show", orphan.threadId]);
    const worktree = shown?.thread.worktreePath ?? "";
    // Only a T3 worktree: never the root checkout or a person's directory.
    if (!worktree.startsWith(`${WORKTREES}/`)) continue;
    const processes = dryRun ? pidsIn(worktree).length : await stopIn(worktree);
    console.error(`live-implementers: ${dryRun ? "would stop" : "stopped"} orphan ${orphan.title} in ${worktree} (${processes} processes)`);
    reaped.push({ threadId: orphan.threadId, title: orphan.title, worktree, processes });
  }
  print({ live: liveImplementers(threads, orphans), reaped });
}
