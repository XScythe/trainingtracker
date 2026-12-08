import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  deferredThreads,
  GRACE_MS,
  liveImplementerThreads,
  liveRuns,
  orphanThreads,
  threadIdsIn,
  unrepresented,
  type ThreadRow,
} from "./live-implementers";

const id = (n: number) => `workflow:${String(n).padStart(64, "0")}`;
const now = Date.parse("2026-12-06T14:00:00Z");
const old = new Date(now - GRACE_MS - 60_000).toISOString();
const thread = (n: number, over: Partial<ThreadRow> = {}): ThreadRow => ({
  threadId: id(n),
  title: "tt-implement: implement",
  status: "running",
  createdAt: old,
  createdBy: "system",
  ...over,
});

describe("orphanThreads", () => {
  test("a live factory thread no live run owns is an orphan", () => {
    const threads = [thread(1), thread(2), thread(3, { title: "tt-review: rework-1" })];
    expect(orphanThreads(threads, new Set([id(2)]), now).map((t) => t.threadId)).toEqual([id(1), id(3)]);
  });

  test("a young thread is left alone: its run may not have journaled it yet", () => {
    expect(orphanThreads([thread(1, { createdAt: new Date(now - 60_000).toISOString() })], new Set(), now)).toEqual([]);
  });

  test("a person's thread, an ended thread and a non-factory workflow thread are never orphans", () => {
    const threads = [
      thread(1, { createdBy: "user" }),
      thread(2, { threadId: "20f03c48-b3f0-4000-ab95-9f153378a715" }),
      thread(3, { status: "interrupted" }),
      thread(4, { status: "failed" }),
      thread(5, { title: "other: step" }),
    ];
    expect(orphanThreads(threads, new Set(), now)).toEqual([]);
  });
});

describe("deferredThreads", () => {
  const born = (ago: number) => new Date(now - ago).toISOString();
  test("a live factory thread no run owns is deferred up to and at the end of its grace period, then an orphan", () => {
    const threads = [thread(1, { createdAt: born(0) }), thread(2, { createdAt: born(GRACE_MS) }), thread(3)];
    expect(deferredThreads(threads, new Set(), now).map((t) => t.threadId)).toEqual([id(1), id(2)]);
    expect(orphanThreads(threads, new Set(), now).map((t) => t.threadId)).toEqual([id(3)]);
  });
  test("an owned, ended or person's thread is not deferred, however young", () => {
    const young = { createdAt: born(0) };
    const threads = [thread(1, young), thread(2, { ...young, status: "completed" }), thread(3, { ...young, createdBy: "user" })];
    expect(deferredThreads(threads, new Set([id(1)]), now)).toEqual([]);
  });
});

describe("liveImplementerThreads", () => {
  test("counts live implementer threads that are not confirmed stopped", () => {
    const threads = [thread(1), thread(2), thread(3, { title: "tt-review: rework-1" }), thread(4, { status: "completed" })];
    expect(liveImplementerThreads(threads, new Set([id(1)])).map((t) => t.threadId)).toEqual([id(2)]);
    expect(liveImplementerThreads(threads, new Set()).map((t) => t.threadId)).toEqual([id(1), id(2)]);
  });
});

describe("unrepresented", () => {
  test("a live thread a live implement run owns is that run's slot; the others are not", () => {
    expect(unrepresented([thread(1), thread(2)], new Set([id(1)])).map((t) => t.threadId)).toEqual([id(2)]);
  });
});

describe("liveRuns", () => {
  test("paused and waiting factory runs still own their threads; ended ones do not", () => {
    const runs = ["running", "waiting", "paused", "completed", "stopped", "skipped", "cancelled"].map((status, i) => ({
      runId: String(i),
      workflow: "tt-implement",
      status,
    }));
    expect(liveRuns([...runs, { runId: "x", workflow: "other", status: "running" }]).map((r) => r.status)).toEqual([
      "running",
      "waiting",
      "paused",
    ]);
  });
});

test("threadIdsIn finds each workflow thread id a run mentions once", () => {
  expect(threadIdsIn(`{"threadId":"${id(1)}"},{"threadId":"${id(1)}"},{"threadId":"${id(2)}"}`)).toEqual([id(1), id(2)]);
});

// ---------- The command, against a stub `t3` ----------
// The stub answers from a state file. A thread's detail is "running" while its pid file names a live process, so a
// sweep that kills the agent is what makes T3 report the stop; `stuck` threads stay running whatever happens.

type Detail = { status: string; worktreePath: string | null; stuck?: boolean; watch?: string } | "fail";
type Stub = {
  threadList: ThreadRow[] | "fail" | "garbage" | "object";
  workflowList: { runId: string; workflow: string; status: string }[] | "fail" | "garbage" | "object";
  shows: Record<string, string>;
  details: Record<string, Detail>;
  listCap?: number;
};

const STUB = `#!${process.execPath}
import { readFileSync, existsSync } from "node:fs";
const state = JSON.parse(readFileSync(process.env.STUB_STATE, "utf8"));
const [group, verb, arg] = process.argv.slice(2);
const answer = (value) => {
  if (value === "fail") { console.error("boom"); process.exit(1); }
  if (value === "garbage") { console.log("not json {"); process.exit(0); }
  if (value === "object") { console.log("{}"); process.exit(0); }
  console.log(typeof value === "string" ? value : JSON.stringify(value));
};
if (group === "thread" && verb === "list") answer(state.threadList);
else if (group === "workflow" && verb === "list") {
  // Like T3: newest first, capped at a page (500 rows) unless filtered by --status.
  const rows = state.workflowList;
  const at = process.argv.indexOf("--status");
  if (!Array.isArray(rows)) answer(rows);
  else answer(at < 0 ? rows.slice(0, state.listCap ?? 500) : rows.filter((r) => r.status === process.argv[at + 1]));
}
else if (group === "workflow" && verb === "show") answer(state.shows[arg] ?? "fail");
else if (group === "thread" && verb === "show") {
  const d = state.details[arg] ?? "fail";
  if (d === "fail") answer("fail");
  else {
    let status = d.status;
    if (d.watch) {
      let alive = false;
      try { process.kill(Number(readFileSync(d.watch, "utf8")), 0); alive = true; } catch {}
      status = alive || d.stuck ? "running" : "interrupted";
    }
    answer({ thread: { threadId: arg, status, worktreePath: d.worktreePath } });
  }
} else { console.error("unexpected " + process.argv.slice(2).join(" ")); process.exit(2); }
`;

let sandbox: string;
let children: Bun.Subprocess[] = [];
const home = () => join(sandbox, "home");
const worktree = (name: string) => {
  const dir = join(home(), ".t3", "worktrees", "trainingtracker", name);
  mkdirSync(dir, { recursive: true });
  return dir;
};

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), "live-implementers-"));
  mkdirSync(join(sandbox, "bin"));
  writeFileSync(join(sandbox, "bin", "t3"), STUB, { mode: 0o755 });
});
afterEach(() => {
  for (const child of children) child.kill("SIGKILL");
  children = [];
  rmSync(sandbox, { recursive: true, force: true });
});

/** Starts a process whose working directory is `dir`; returns the file holding its pid. */
function agentIn(dir: string, ignoreTerm = false): string {
  const child = Bun.spawn(["bash", "-c", ignoreTerm ? "trap '' TERM; while :; do sleep 1; done" : "exec sleep 300"], { cwd: dir });
  children.push(child);
  const file = join(sandbox, `pid-${child.pid}`);
  writeFileSync(file, String(child.pid));
  return file;
}
const alive = (pidFile: string) => {
  try {
    process.kill(Number(readFileSync(pidFile, "utf8")), 0);
    return true;
  } catch {
    return false;
  }
};

type Out = {
  deferred: { threadId: string }[];
  settled: boolean;
  live: number | null;
  unrepresented: number | null;
  reaped: { threadId: string }[];
  unstopped: { threadId: string; why: string }[];
  error?: string;
};
async function command(stub: Partial<Stub>, args: string[] = []): Promise<Out> {
  const state: Stub = { threadList: [], workflowList: [], shows: {}, details: {}, ...stub };
  writeFileSync(join(sandbox, "state.json"), JSON.stringify(state));
  const proc = Bun.spawn([process.execPath, join(import.meta.dir, "live-implementers.ts"), ...args], {
    env: {
      ...process.env,
      HOME: home(),
      PATH: `${join(sandbox, "bin")}:${process.env.PATH}`,
      STUB_STATE: join(sandbox, "state.json"),
      TT_STOP_GRACE_MS: "300",
      TT_CONFIRM_MS: "1500",
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = await new Response(proc.stdout).text();
  expect(await proc.exited).toBe(0);
  return JSON.parse(out) as Out;
}
const real = (n: number, over: Partial<ThreadRow> = {}) =>
  thread(n, { createdAt: new Date(Date.now() - GRACE_MS - 60_000).toISOString(), ...over });
const ids = (rows: { threadId: string }[]) => rows.map((r) => r.threadId);

describe("the command stops an orphan's T3 turn before it leaves the count", () => {
  test("a waiting run older than a page of `t3 workflow list` still owns its thread", async () => {
    const dir = worktree("t3-a");
    const pid = agentIn(dir);
    const ticks = [1, 2, 3].map((n) => ({ runId: `tick${n}`, workflow: "tt-reap", status: "completed" }));
    const out = await command({
      threadList: [real(1)],
      workflowList: [...ticks, { runId: "review", workflow: "tt-review", status: "waiting" }],
      listCap: 3,
      shows: { review: `{"threadId":"${id(1)}"}` },
      details: { [id(1)]: { status: "running", worktreePath: dir, watch: pid } },
    });
    expect(out.reaped).toEqual([]);
    expect(alive(pid)).toBe(true);
  });

  test("a worktree agent is stopped and T3 then reports the thread stopped: gone from the count", async () => {
    const dir = worktree("t3-a");
    const pid = agentIn(dir);
    const out = await command({ threadList: [real(1)], details: { [id(1)]: { status: "running", worktreePath: dir, watch: pid } } });
    expect(out).toMatchObject({ live: 0, unrepresented: 0, unstopped: [] });
    expect(ids(out.reaped)).toEqual([id(1)]);
    expect(alive(pid)).toBe(false);
  });

  test("an agent that ignores TERM is killed, and stops counting once T3 says so", async () => {
    const dir = worktree("t3-a");
    const pid = agentIn(dir, true);
    const out = await command({ threadList: [real(1)], details: { [id(1)]: { status: "running", worktreePath: dir, watch: pid } } });
    expect(out.live).toBe(0);
    expect(alive(pid)).toBe(false);
  });

  test("a valid worktree with no process to signal leaves a live thread counted", async () => {
    const dir = worktree("t3-a");
    const out = await command({ threadList: [real(1)], details: { [id(1)]: { status: "running", worktreePath: dir } } });
    expect(out).toMatchObject({ live: 1, unrepresented: 1, reaped: [] });
    expect(ids(out.unstopped)).toEqual([id(1)]);
  });

  test("processes signalled but the thread still live (the turn resumed or is stuck): still counted", async () => {
    const dir = worktree("t3-a");
    const pid = agentIn(dir);
    const out = await command({
      threadList: [real(1)],
      details: { [id(1)]: { status: "running", worktreePath: dir, watch: pid, stuck: true } },
    });
    expect(out).toMatchObject({ live: 1, reaped: [] });
    expect(out.unstopped[0].why).toContain("still live");
    expect(alive(pid)).toBe(false);
  });

  test("a thread detail that cannot be read stays counted", async () => {
    const out = await command({ threadList: [real(1)], details: { [id(1)]: "fail" } });
    expect(out).toMatchObject({ live: 1, reaped: [] });
    expect(out.unstopped[0].why).toBe("thread detail unavailable");
  });

  test("a thread with no worktree (a root-workspace agent) is not swept and stays counted while live", async () => {
    const out = await command({ threadList: [real(1)], details: { [id(1)]: { status: "running", worktreePath: null } } });
    expect(out).toMatchObject({ live: 1, reaped: [] });
    expect(out.unstopped[0].why).toContain("no T3 worktree");
  });

  test("a directory outside T3's worktrees is never swept: its processes live and the thread stays counted", async () => {
    const outside = join(sandbox, "checkout");
    mkdirSync(outside);
    const pid = agentIn(outside);
    const out = await command({ threadList: [real(1)], details: { [id(1)]: { status: "running", worktreePath: outside, watch: pid } } });
    expect(out).toMatchObject({ live: 1, reaped: [] });
    expect(alive(pid)).toBe(true);
  });

  test("a path that only shares a prefix with the worktrees directory is outside it", async () => {
    const sibling = join(home(), ".t3", "worktrees-old");
    mkdirSync(sibling, { recursive: true });
    const pid = agentIn(sibling);
    const out = await command({ threadList: [real(1)], details: { [id(1)]: { status: "running", worktreePath: sibling, watch: pid } } });
    expect(out.live).toBe(1);
    expect(alive(pid)).toBe(true);
  });

  test("a thread T3 already reports ended needs no sweep, whatever its worktree: it leaves the count", async () => {
    const out = await command({ threadList: [real(1)], details: { [id(1)]: { status: "interrupted", worktreePath: null } } });
    expect(out).toMatchObject({ live: 0, unstopped: [] });
    expect(ids(out.reaped)).toEqual([id(1)]);
  });

  test("one orphan stopped and one not: only the stopped one leaves the count", async () => {
    const dirA = worktree("t3-a");
    const pid = agentIn(dirA);
    const out = await command({
      threadList: [real(1), real(2)],
      details: {
        [id(1)]: { status: "running", worktreePath: dirA, watch: pid },
        [id(2)]: { status: "running", worktreePath: null },
      },
    });
    expect(out.live).toBe(1);
    expect(ids(out.reaped)).toEqual([id(1)]);
    expect(ids(out.unstopped)).toEqual([id(2)]);
  });

  test("an unconfirmed orphan that is not an implementer does not count as one", async () => {
    const out = await command({
      threadList: [real(1, { title: "tt-risk: risk" })],
      details: { [id(1)]: { status: "running", worktreePath: null } },
    });
    expect(out).toMatchObject({ live: 0, unrepresented: 0 });
    expect(ids(out.unstopped)).toEqual([id(1)]);
  });

  test("--dry-run signals nothing and keeps every live thread counted", async () => {
    const dir = worktree("t3-a");
    const pid = agentIn(dir);
    const out = await command({ threadList: [real(1)], details: { [id(1)]: { status: "running", worktreePath: dir, watch: pid } } }, [
      "--dry-run",
    ]);
    expect(out).toMatchObject({ live: 1, reaped: [] });
    expect(alive(pid)).toBe(true);
  });
});

describe("the command gives no census when a required listing is unavailable", () => {
  const orphanInWorktree = () => {
    const dir = worktree("t3-a");
    const pid = agentIn(dir);
    return { pid, dir };
  };

  test.each([["fail"], ["garbage"], ["object"]] as const)("`t3 thread list` that is %s: no count, no sweep", async (mode) => {
    const { pid, dir } = orphanInWorktree();
    const out = await command({ threadList: mode, details: { [id(1)]: { status: "running", worktreePath: dir, watch: pid } } });
    expect(out).toMatchObject({ live: null, unrepresented: null, reaped: [] });
    expect(out.error).toContain("thread list");
    expect(alive(pid)).toBe(true);
  });

  test.each([["fail"], ["garbage"], ["object"]] as const)("`t3 workflow list` that is %s: no count, no sweep", async (mode) => {
    const { pid, dir } = orphanInWorktree();
    const out = await command({
      threadList: [real(1)],
      workflowList: mode,
      details: { [id(1)]: { status: "running", worktreePath: dir, watch: pid } },
    });
    expect(out).toMatchObject({ live: null, unrepresented: null, reaped: [] });
    expect(out.error).toContain("workflow list");
    expect(alive(pid)).toBe(true);
  });

  test("a live run whose `workflow show` fails still gives a count, reaps nothing, and keeps its thread counted", async () => {
    const { pid, dir } = orphanInWorktree();
    const out = await command({
      threadList: [real(1)],
      workflowList: [{ runId: "r1", workflow: "tt-implement", status: "running" }],
      shows: { r1: "fail" },
      details: { [id(1)]: { status: "running", worktreePath: dir, watch: pid } },
    });
    expect(out).toMatchObject({ live: 1, reaped: [] });
    expect(alive(pid)).toBe(true);
  });
});

describe("the command says whether it settled everything", () => {
  const ended = { status: "interrupted", worktreePath: null };
  const live = { status: "running", worktreePath: null };
  const run = { runId: "r1", workflow: "tt-implement", status: "running" };

  test("an empty census is settled", async () => {
    expect(await command({})).toMatchObject({ live: 0, deferred: [], settled: true });
  });
  test("every orphan confirmed stopped is settled, as is a thread a live run owns", async () => {
    expect(await command({ threadList: [real(1)], details: { [id(1)]: ended } })).toMatchObject({ settled: true });
    const owned = await command({ threadList: [real(1)], workflowList: [run], shows: { r1: `{"threadId":"${id(1)}"}` } });
    expect(owned).toMatchObject({ settled: true });
  });
  test.each(["threadList", "workflowList"] as const)("an unavailable %s is not settled", async (listing) => {
    expect(await command({ [listing]: "fail" })).toMatchObject({ live: null, settled: false });
  });
  test.each(["fail", "garbage", "", '{"steps":['])("a live run whose detail is %j is not settled and reaps nothing", async (show) => {
    const out = await command({ threadList: [real(1)], workflowList: [run], shows: { r1: show }, details: { [id(1)]: ended } });
    expect(out).toMatchObject({ reaped: [], settled: false });
  });
  test("an orphan not confirmed stopped is not settled, even next to one that was", async () => {
    const out = await command({ threadList: [real(1), real(2)], details: { [id(1)]: ended, [id(2)]: live } });
    expect(ids(out.reaped)).toEqual([id(1)]);
    expect(out.settled).toBe(false);
  });
  test("a young unowned thread of any factory workflow is listed as deferred and is not settled", async () => {
    const out = await command({ threadList: [thread(1, { createdAt: new Date().toISOString(), title: "tt-review: rework-1" })] });
    expect(ids(out.deferred)).toEqual([id(1)]);
    expect(out.settled).toBe(false);
  });
});

describe("the command separates implementer threads a run stands for from those it does not", () => {
  const run = (workflow: string, status = "running") => ({ runId: "r1", workflow, status });
  const showing = (n: number) => `{"steps":[{"threadId":"${id(n)}"}]}`;

  test("a live implement run's own thread is that run's slot: live 1, unrepresented 0", async () => {
    const out = await command({ threadList: [real(1)], workflowList: [run("tt-implement")], shows: { r1: showing(1) } });
    expect(out).toMatchObject({ live: 1, unrepresented: 0, unstopped: [] });
  });

  test("a live thread no run owns is unrepresented", async () => {
    const out = await command({
      threadList: [real(1)],
      details: { [id(1)]: { status: "running", worktreePath: null } },
    });
    expect(out).toMatchObject({ live: 1, unrepresented: 1 });
  });

  test("a thread inside the grace period is no orphan, but it uses a slot no run counts", async () => {
    const out = await command({ threadList: [thread(1, { createdAt: new Date().toISOString() })] });
    expect(out).toMatchObject({ live: 1, unrepresented: 1, reaped: [], unstopped: [] });
  });

  test("an implementer thread owned only by a run that is not an implement run is unrepresented", async () => {
    const out = await command({ threadList: [real(1)], workflowList: [run("tt-review")], shows: { r1: showing(1) } });
    expect(out).toMatchObject({ live: 1, unrepresented: 1 });
  });

  test("an implement run and an unowned thread: the unowned one is the only unrepresented", async () => {
    const out = await command({
      threadList: [real(1), real(2)],
      workflowList: [run("tt-implement")],
      shows: { r1: showing(1) },
      details: { [id(2)]: { status: "running", worktreePath: null } },
    });
    expect(out).toMatchObject({ live: 2, unrepresented: 1 });
  });

  test("an ended run owns nothing", async () => {
    const out = await command({
      threadList: [real(1)],
      workflowList: [run("tt-implement", "completed")],
      shows: { r1: showing(1) },
      details: { [id(1)]: { status: "running", worktreePath: null } },
    });
    expect(out).toMatchObject({ live: 1, unrepresented: 1 });
  });
});
