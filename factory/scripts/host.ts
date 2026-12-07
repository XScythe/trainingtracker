// The agent host's load, and the factory threads living on it. `status.ts` reports both; dispatch (`ready-tickets.ts`)
// starts nothing while the host is overloaded. On 2026-12-06 orphaned implementers and their checks drove the 6-core,
// 12 GB host to load 92 with swap full, and nothing reported it.
import { cpus } from "node:os";
import { readdirSync, readFileSync, readlinkSync } from "node:fs";

export type HostState = { load1: number; cores: number; memAvailableMb: number; swapFreeMb: number; overloaded: string | null };

/** Over twice the cores in the 1-minute load, or under 1 GB of RAM available, is overloaded. Free swap alone is not:
 * stale pages stay swapped out while plenty of RAM is free. */
export function hostState(loadavg: string, meminfo: string, cores: number): HostState {
  const load1 = Number(loadavg.split(" ")[0]);
  const kb = (field: string) => Number(new RegExp(`^${field}:\\s+(\\d+)`, "m").exec(meminfo)?.[1] ?? Number.NaN);
  const memAvailableMb = Math.round(kb("MemAvailable") / 1024);
  const swapFreeMb = Math.round(kb("SwapFree") / 1024);
  const reasons = [
    load1 > 2 * cores ? `load ${load1} on ${cores} cores` : null,
    memAvailableMb < 1024 ? `${memAvailableMb} MB of RAM available` : null,
  ].filter(Boolean);
  return { load1, cores, memAvailableMb, swapFreeMb, overloaded: reasons.length > 0 ? reasons.join(", ") : null };
}

/** This machine's state, or null where /proc cannot be read (not Linux): then nothing is held back. */
export function readHost(): HostState | null {
  try {
    return hostState(readFileSync("/proc/loadavg", "utf8"), readFileSync("/proc/meminfo", "utf8"), cpus().length);
  } catch {
    return null;
  }
}

/** The fields of a `t3 thread list --json` row this reads. */
export type ThreadRow = { threadId: string; title: string; status: string; createdAt: string; createdBy: string };

const LIVE_THREAD = ["running", "starting", "waiting", "queued", "preparing"];

/** A live thread T3 made for a factory workflow's agent; a person's thread never matches. */
export const isLiveFactoryThread = (thread: ThreadRow): boolean =>
  thread.createdBy === "system" &&
  thread.threadId.startsWith("workflow:") &&
  thread.title.startsWith("tt-") &&
  LIVE_THREAD.includes(thread.status);

/** Processes whose working directory is `dir` or inside it. */
export function processesIn(dir: string): number {
  if (dir === "") return 0;
  let count = 0;
  for (const pid of readdirSync("/proc")) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const cwd = readlinkSync(`/proc/${pid}/cwd`);
      if (cwd === dir || cwd.startsWith(`${dir}/`)) count += 1;
    } catch {
      // gone, or not ours
    }
  }
  return count;
}
