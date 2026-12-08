// Stops factory agent threads that outlived their workflow run, then counts the implementer threads still live, so
// dispatch caps what actually runs and not only the runs it started.
// When an agent's turn is cut short (a spent usage limit), its workflow run fails and moves on, but T3 resumes the
// thread's turn later on its own: the agent works on, runs checks, and nothing reads its result. After one reset the
// host had six implementers against a cap of three, two full checks at once, and load 92.
// An orphan is stopped by signalling every process in its T3 worktree; it only leaves the count once `t3 thread show`
// reports the thread no longer live. A thread whose worktree is missing, outside T3's worktrees (a root-workspace agent
// shares the checkout, which is never swept), whose detail cannot be read, or that is still live after the sweep stays
// counted and is listed under `unstopped`.
// Prints {"live": <live implementer threads>, "unrepresented": <of those, owned by no live tt-implement run>,
// "reaped": [...], "unstopped": [...], "deferred": [...], "settled": <boolean>}. When a required listing fails or is not
// JSON it prints {"live": null, "unrepresented": null, "settled": false, "error": "..."} and reaps nothing: dispatch must
// start nothing without a census. `settled` is true only when every live run could be read and no unowned factory thread
// is left live, whether not confirmed stopped (`unstopped`) or still inside its grace period (`deferred`); anything else
// asks for another sweep, so a failed census is never mistaken for an empty one.
// Usage: bun factory/scripts/live-implementers.ts [--dry-run]
//   TT_STOP_GRACE_MS (5000): wait between TERM and KILL; TT_CONFIRM_MS (15000): how long to wait for T3 to show the stop.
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
const LIVE_RUN = ["running", "waiting", "paused"];
const WORKTREES = join(homedir(), ".t3", "worktrees");
const IMPLEMENT_RUN = "tt-implement";
/** A thread this young may belong to a run that has not journaled it yet. */
export const GRACE_MS = 15 * 60 * 1000;

/** A live thread T3 made for a factory workflow's agent; a person's thread never matches. */
const isFactoryThread = (thread: ThreadRow) =>
  thread.createdBy === "system" &&
  thread.threadId.startsWith("workflow:") &&
  thread.title.startsWith("tt-") &&
  LIVE_THREAD.includes(thread.status);

const unowned = (threads: readonly ThreadRow[], owned: ReadonlySet<string>) =>
  threads.filter((thread) => isFactoryThread(thread) && !owned.has(thread.threadId));
const pastGrace = (thread: ThreadRow, now: number) => now - Date.parse(thread.createdAt) > GRACE_MS;

/** Live factory threads no live run owns, older than the grace period. Paused and waiting runs still own theirs. */
export function orphanThreads(threads: readonly ThreadRow[], owned: ReadonlySet<string>, now: number): ThreadRow[] {
  return unowned(threads, owned).filter((thread) => pastGrace(thread, now));
}

/** Live factory threads no live run owns that are too young to judge: a later sweep has to look at them again. */
export function deferredThreads(threads: readonly ThreadRow[], owned: ReadonlySet<string>, now: number): ThreadRow[] {
  return unowned(threads, owned).filter((thread) => !pastGrace(thread, now));
}

/** Implementer threads that are live and not confirmed stopped. */
export const liveImplementerThreads = (threads: readonly ThreadRow[], stopped: ReadonlySet<string>): ThreadRow[] =>
  threads.filter((thread) => isFactoryThread(thread) && thread.title.startsWith("tt-implement") && !stopped.has(thread.threadId));

/** Live implementer threads no live implement run stands for: they use a slot the run count does not include. */
export const unrepresented = (live: readonly ThreadRow[], ownedByImplementRuns: ReadonlySet<string>): ThreadRow[] =>
  live.filter((thread) => !ownedByImplementRuns.has(thread.threadId));

/** Runs that have not ended: they may still use their threads. */
export const liveRuns = (runs: readonly RunRow[]): RunRow[] =>
  runs.filter((run) => run.workflow.startsWith("tt-") && !ENDED_RUN.includes(run.status));

/** Whether a command printed JSON: half an answer, or none, does not say which threads a run owns. */
const isJson = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/** Thread ids a run's `t3 workflow show --json` mentions. */
export const threadIdsIn = (shown: string): string[] => [...new Set(shown.match(/workflow:[0-9a-f]{64}/g) ?? [])];

/** A `t3 ... --json` answer, or null when the command failed or printed something that is not JSON. */
const t3Json = <T>(args: string[]): T | null => {
  const r = runIn(factoryDir, ["t3", ...args, "--json"]);
  if (!r.ok) return null;
  try {
    return JSON.parse(r.out) as T;
  } catch {
    return null;
  }
};
/** A listing is an array; anything else is not a census. */
const listing = <T>(args: string[]): T[] | null => {
  const value = t3Json<unknown>(args);
  return Array.isArray(value) ? (value as T[]) : null;
};

type ThreadDetail = { thread?: { status?: string; worktreePath?: string | null } };
/** The thread's status as `t3 thread show` reports it now; null when T3 cannot say. */
const statusOf = (threadId: string): { status: string; worktree: string } | null => {
  const shown = t3Json<ThreadDetail>(["thread", "show", threadId]);
  const status = shown?.thread?.status;
  return typeof status === "string" ? { status, worktree: shown?.thread?.worktreePath ?? "" } : null;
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

const envMs = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 && process.env[name] !== undefined ? value : fallback;
};

/** Signals the agent and its checks: TERM, then KILL whatever is left. Returns how many processes it found. */
async function stopIn(dir: string): Promise<number> {
  const pids = pidsIn(dir);
  signal(pids, "SIGTERM");
  if (pids.length > 0) await Bun.sleep(envMs("TT_STOP_GRACE_MS", 5000));
  signal(pidsIn(dir), "SIGKILL");
  return pids.length;
}

/** Waits for T3 to report the thread no longer live. True only when a fresh read says so. */
async function confirmedStopped(threadId: string, patient: boolean): Promise<boolean> {
  const deadline = Date.now() + (patient ? envMs("TT_CONFIRM_MS", 15000) : 0);
  for (;;) {
    const now = statusOf(threadId);
    if (now !== null && !LIVE_THREAD.includes(now.status)) return true;
    if (Date.now() >= deadline) return false;
    await Bun.sleep(250);
  }
}

type Outcome = { threadId: string; title: string; worktree: string; processes: number };
type Unstopped = Outcome & { why: string };

const unavailable = (error: string) => {
  console.error(`live-implementers: ${error}; nothing is reaped and dispatch gets no census`);
  print({ live: null, unrepresented: null, reaped: [], unstopped: [], deferred: [], settled: false, error });
};

async function main(dryRun: boolean) {
  const threads = listing<ThreadRow>(["thread", "list"]);
  if (threads === null) return unavailable("`t3 thread list` failed or did not print a JSON array");
  // `t3 workflow list` returns at most 500 rows, newest first, and frequent ticks push a long-open run off that page:
  // list each open status on its own so every live run is seen.
  const pages = LIVE_RUN.map((status) => listing<RunRow>(["workflow", "list", "--status", status]));
  if (pages.some((page) => page === null)) return unavailable("`t3 workflow list` failed or did not print a JSON array");
  const runs = pages.flatMap((page) => page ?? []);
  const owned = new Set<string>();
  const ownedByImplement = new Set<string>();
  let complete = true;
  for (const run of liveRuns(runs)) {
    const shown = runIn(factoryDir, ["t3", "workflow", "show", run.runId, "--json"]);
    if (!shown.ok || !isJson(shown.out)) complete = false;
    for (const id of threadIdsIn(shown.out)) {
      owned.add(id);
      if (run.workflow === IMPLEMENT_RUN) ownedByImplement.add(id);
    }
  }
  // A run whose threads could not be read might own any of them: reap nothing rather than a live run's agent.
  const now = Date.now();
  const orphans = complete ? orphanThreads(threads, owned, now) : [];
  const deferred = deferredThreads(threads, owned, now).map(({ threadId, title }) => ({ threadId, title }));
  if (!complete) console.error("live-implementers: a live run could not be read, so nothing is reaped");
  const reaped: Outcome[] = [];
  const unstopped: Unstopped[] = [];
  for (const orphan of orphans) {
    const before = statusOf(orphan.threadId);
    // Only a T3 worktree is swept: never the root checkout or a person's directory.
    const worktree = before?.worktree.startsWith(`${WORKTREES}/`) ? before.worktree : "";
    const outcome: Outcome = { threadId: orphan.threadId, title: orphan.title, worktree, processes: 0 };
    if (dryRun) {
      outcome.processes = worktree === "" ? 0 : pidsIn(worktree).length;
      unstopped.push({ ...outcome, why: "dry run" });
      continue;
    }
    if (worktree !== "") outcome.processes = await stopIn(worktree);
    if (await confirmedStopped(orphan.threadId, outcome.processes > 0)) {
      console.error(`live-implementers: stopped orphan ${orphan.title} (${outcome.processes} processes in ${worktree || "no worktree"})`);
      reaped.push(outcome);
    } else {
      const why =
        before === null
          ? "thread detail unavailable"
          : worktree === ""
            ? "no T3 worktree to sweep, and the thread is still live"
            : "the thread is still live after the sweep";
      console.error(`live-implementers: orphan ${orphan.title} is not confirmed stopped: ${why}`);
      unstopped.push({ ...outcome, why });
    }
  }
  const live = liveImplementerThreads(threads, new Set(reaped.map((r) => r.threadId)));
  const settled = complete && unstopped.length === 0 && deferred.length === 0;
  print({ live: live.length, unrepresented: unrepresented(live, ownedByImplement).length, reaped, unstopped, deferred, settled });
}

if (import.meta.main) await main(process.argv.includes("--dry-run"));
