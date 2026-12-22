// Is the factory running what main says? Prints three separate things, so a record is never read as live state:
//   live: what T3 itself last reported registering, checked against the link and main's workflow file
//   lastVerifiedDeploy: deploy.ts's stamp, a record of what was true at its time (a manual relink leaves it behind)
//   checkout and runs: the root checkout against origin/main, and every open run's version and agent model
//   host and threads: the machine's load, and every live factory agent thread with its run (or "orphan": T3 resumed
//   it after its run ended), worktree and process count; implementers counts the live implementer threads vs the cap
// Any command that fails reports "unknown: <why>" in place of its value, and `verdict` is "ok" only when every part
// was checked live and agrees. Usage: bun factory/scripts/status.ts [--root <dir>]   (default: the root checkout from
// factory.json)
import { existsSync, lstatSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CmdResult, DEPLOYED_STAMP, factoryDir, lastRegistered, print, readConfig, runIn } from "./lib";
import { WORKFLOW_LINK } from "./workflow-link";
import { type HostState, isLiveFactoryThread, processesIn, readHost, type ThreadRow } from "./host";
import { loadWorkflowFile } from "./workflow-load";

const WORKFLOW = "factory/workflows/trainingtracker-factory.ts";

type Stamp = { blob: string; at: string };
type Run = { runId: string; workflow: string; version: number; title: string; status: string };
type RunDetail = { steps: { kind: string; status: string; threadId: string | null }[] };
type Cmd = CmdResult;
const UNKNOWN = "unknown:";
const ORPHAN = "orphan: its run has ended";
const failed = (what: string, cmd: Cmd) => `${UNKNOWN} ${what} failed${cmd.err ? `: ${cmd.err.split("\n")[0]}` : ""}`;

/** What T3 runs now, from its own newest registration report, the link, and the versions main's file defines. */
export function liveState(input: {
  link: { target: string; changedMs: number } | null;
  rootFile: string;
  registered: { atMs: number; workflows: string[] } | null;
  expected: string[] | { error: string };
}): string {
  const { link, registered, expected } = input;
  if (!link) return `not deployed: no link at ${WORKFLOW_LINK}`;
  if (link.target !== input.rootFile) return `wrong link: it points at ${link.target}, not the root checkout's file`;
  if (!registered) return `${UNKNOWN} T3's trace log holds no registration report (it rotates); run bun factory/scripts/deploy.ts`;
  const at = new Date(registered.atMs).toISOString();
  if (registered.atMs < link.changedMs) {
    return `${UNKNOWN} the link changed at ${new Date(link.changedMs).toISOString()}, after T3's last registration report (${at})`;
  }
  if ("error" in expected) return `${UNKNOWN} cannot list the versions main's file defines: ${expected.error}`;
  const names = new Set(expected.map((tag) => tag.split("@")[0]));
  const ours = registered.workflows.filter((tag) => names.has(tag.split("@")[0]));
  const missing = expected.filter((tag) => !ours.includes(tag));
  const extra = ours.filter((tag) => !expected.includes(tag));
  if (missing.length === 0 && extra.length === 0) return `matches main: T3 registered every version main's file defines (reported ${at})`;
  return `differs from main (reported ${at}):${missing.length ? ` missing ${missing.join(", ")}` : ""}${extra.length ? ` extra ${extra.join(", ")}` : ""}`;
}

/** What deploy.ts's stamp records: true when it was written, not necessarily now. */
export function deployRecord(stamp: Stamp | null | { error: string }, blobs: { checkout: string | null; main: string | null }): string {
  if (!stamp) return "none: no deploy stamp yet (bun factory/scripts/deploy.ts writes one)";
  if ("error" in stamp) return `${UNKNOWN} unreadable stamp: ${stamp.error}`;
  if (blobs.main === null) return `${UNKNOWN} deployed ${stamp.at}, but main's file could not be read to compare`;
  if (stamp.blob === blobs.main) return `deployed main's file at ${stamp.at}`;
  if (stamp.blob === blobs.checkout) return `deployed the root checkout's file at ${stamp.at}; main has moved on since`;
  return `deployed ${stamp.at} from a file that is neither the checkout's nor main's`;
}

/** "ok" only when the live state matches main and nothing else is unknown or off. */
export function verdict(parts: {
  live: string;
  checkout: { branch: string; clean: boolean | string; behindMain: number | string };
  runs: unknown;
  host?: HostState | null;
  threads?: { run: string }[] | string;
  implementers?: { live: number; cap: number };
}): string {
  const values = [parts.live, parts.checkout.branch, parts.checkout.clean, parts.checkout.behindMain, parts.runs];
  const runModels = Array.isArray(parts.runs) ? parts.runs.map((r: { model: unknown }) => r.model) : [];
  if ([...values, ...runModels].some((v) => typeof v === "string" && v.startsWith(UNKNOWN)))
    return "unknown: see the fields marked unknown";
  if (!parts.live.startsWith("matches main")) return `attention: ${parts.live}`;
  if (parts.host?.overloaded) return `attention: host overloaded (${parts.host.overloaded})`;
  const orphans = Array.isArray(parts.threads) ? parts.threads.filter((t) => t.run === ORPHAN).length : 0;
  if (orphans > 0) return `attention: ${orphans} orphaned factory thread(s) still running`;
  if (parts.implementers && parts.implementers.live > parts.implementers.cap)
    return `attention: ${parts.implementers.live} implementer threads live, cap ${parts.implementers.cap}`;
  if (parts.checkout.branch !== "main" || parts.checkout.clean !== true || parts.checkout.behindMain !== 0) {
    return "attention: the root checkout is not a clean, current main";
  }
  return "ok";
}

if (import.meta.main) {
  const rootArg = process.argv.indexOf("--root");
  const project = rootArg > 0 ? process.argv[rootArg + 1] : readConfig().project;
  // Git reads the root checkout; t3 runs from the factory, so a root checkout that is gone still lists the runs.
  const sh = (cmd: string[]): Cmd => runIn(cmd[0] === "t3" ? factoryDir : project, cmd);
  const json = <T>(what: string, cmd: Cmd): T | string => {
    if (!cmd.ok) return failed(what, cmd);
    try {
      return JSON.parse(cmd.out) as T;
    } catch {
      return `${UNKNOWN} ${what} printed no JSON`;
    }
  };

  const fetched = sh(["git", "fetch", "-q", "origin", "main"]);
  const branch = sh(["git", "branch", "--show-current"]);
  const porcelain = sh(["git", "status", "--porcelain"]);
  const behind = sh(["git", "rev-list", "--count", "HEAD..origin/main"]);
  const checkout = {
    branch: branch.ok ? branch.out || "(detached)" : failed("git branch", branch),
    clean: porcelain.ok ? porcelain.out === "" : failed("git status", porcelain),
    behindMain: !fetched.ok
      ? failed("git fetch (origin/main may be stale)", fetched)
      : behind.ok
        ? Number(behind.out)
        : failed("git rev-list", behind),
  };

  const mainFile = sh(["git", "show", `origin/main:${WORKFLOW}`]);
  let expected: string[] | { error: string };
  if (!mainFile.ok) expected = { error: failed("git show origin/main", mainFile) };
  else {
    const copy = join(tmpdir(), `tt-status-main-${process.pid}.ts`);
    writeFileSync(copy, mainFile.out);
    try {
      expected = (await loadWorkflowFile(copy)).map((w) => `${w.name}@${w.version}`);
    } catch (error) {
      expected = { error: String(error) };
    }
  }
  let link: { target: string; changedMs: number } | null = null;
  try {
    link = { target: readlinkSync(WORKFLOW_LINK), changedMs: lstatSync(WORKFLOW_LINK).mtimeMs };
  } catch {
    link = null;
  }
  const rootFile = join(project, WORKFLOW);
  const live = liveState({ link, rootFile, registered: lastRegistered(), expected });

  let stamp: Stamp | null | { error: string } = null;
  if (existsSync(DEPLOYED_STAMP)) {
    try {
      stamp = JSON.parse(readFileSync(DEPLOYED_STAMP, "utf8")) as Stamp;
    } catch (error) {
      stamp = { error: String(error) };
    }
  }
  const checkoutBlob = sh(["git", "hash-object", rootFile]);
  const mainBlob = sh(["git", "rev-parse", `origin/main:${WORKFLOW}`]);
  const lastVerifiedDeploy = deployRecord(stamp, {
    checkout: checkoutBlob.ok ? checkoutBlob.out : null,
    main: mainBlob.ok ? mainBlob.out : null,
  });

  // `t3 workflow list` returns at most 500 rows, newest first: list each open status on its own so a long-open run
  // is not pushed off the page by frequent ticks.
  const pages = ["running", "waiting", "paused"].map((status) =>
    json<Run[]>("t3 workflow list", sh(["t3", "workflow", "list", "--status", status, "--json"])),
  );
  const listFailure = pages.find((page): page is string => typeof page === "string");
  const list = listFailure ?? pages.flatMap((page) => (typeof page === "string" ? [] : page));
  // Every thread an open run used, so a live factory thread that none of them owns shows as an orphan.
  const owner = new Map<string, string>();
  let ownersKnown = typeof list !== "string";
  const runs =
    typeof list === "string"
      ? list
      : list
          .filter((r) => ["running", "waiting", "paused"].includes(r.status))
          .map((r) => {
            const detail = json<RunDetail>("t3 workflow show", sh(["t3", "workflow", "show", r.runId, "--json"]));
            if (typeof detail === "string") ownersKnown = false;
            else for (const step of detail.steps) if (step.threadId) owner.set(step.threadId, `${r.workflow}@${r.version} ${r.title}`);
            let model: string | null;
            if (typeof detail === "string") model = detail;
            else {
              const agent = detail.steps.findLast((s) => s.kind === "agent" && s.threadId);
              if (!agent?.threadId)
                model = null; // no agent has started yet
              else {
                const thread = json<{ thread?: { model?: string } }>(
                  "t3 thread show",
                  sh(["t3", "thread", "show", agent.threadId, "--json"]),
                );
                model = typeof thread === "string" ? thread : (thread.thread?.model ?? `${UNKNOWN} t3 thread show printed no model`);
              }
            }
            return { run: `${r.workflow}@${r.version}`, status: r.status, title: r.title, model };
          });

  const host = readHost();
  const listed = json<ThreadRow[]>("t3 thread list", sh(["t3", "thread", "list", "--json"]));
  const threads =
    typeof listed === "string"
      ? listed
      : listed.filter(isLiveFactoryThread).map((t) => {
          const shown = json<{ thread?: { worktreePath?: string | null } }>(
            "t3 thread show",
            sh(["t3", "thread", "show", t.threadId, "--json"]),
          );
          const worktree = typeof shown === "string" ? shown : (shown.thread?.worktreePath ?? "");
          return {
            thread: t.title,
            status: t.status,
            run: owner.get(t.threadId) ?? (ownersKnown ? ORPHAN : `${UNKNOWN} a run could not be read`),
            worktree,
            processes: worktree.startsWith("/") ? processesIn(worktree) : 0,
            threadId: t.threadId,
          };
        });
  const implementers = {
    live: Array.isArray(threads) ? threads.filter((t) => t.thread.startsWith("tt-implement")).length : 0,
    cap: readConfig().throttle.maxParallelImplementations,
  };
  print({
    verdict: verdict({ live, checkout, runs, host, threads, implementers }),
    live,
    lastVerifiedDeploy,
    checkout,
    host,
    implementers,
    threads,
    runs,
  });
}
