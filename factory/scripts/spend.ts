// Factory spend from OpenCode's session records: every agent thread a workflow starts is a session titled
// "<workflow>: <step>", and its subagents are child sessions.
import { homedir } from "node:os";
import { join } from "node:path";

export type Session = {
  id: string;
  parentID?: string;
  title?: string;
  cost?: number;
  model?: { id?: string };
  time?: { created?: number };
};

export type Spend = { totalUsd: number; byStep: Record<string, number> };

/** Sums cost per "<workflow>: <step>" (round numbers dropped) for factory sessions created since `sinceMs`, subagents included. */
export function factorySpend(sessions: Session[], sinceMs: number): Spend {
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const root = (session: Session) => {
    let current = session;
    for (let depth = 0; current.parentID && byId.has(current.parentID) && depth < 20; depth++) current = byId.get(current.parentID)!;
    return current;
  };
  const byStep: Record<string, number> = {};
  let totalUsd = 0;
  for (const session of sessions) {
    const top = root(session);
    const title = top.title ?? "";
    if (!/^tt-[a-z]+: /.test(title) || (top.time?.created ?? 0) < sinceMs) continue;
    const step = title.replace(/-\d+(?:-\d+)*$/, "");
    const cost = session.cost ?? 0;
    byStep[step] = (byStep[step] ?? 0) + cost;
    totalUsd += cost;
  }
  for (const key of Object.keys(byStep)) byStep[key] = Math.round(byStep[key] * 100) / 100;
  return { totalUsd: Math.round(totalUsd * 100) / 100, byStep };
}

export function readSessions(limit = 2000): Session[] {
  const opencode = Bun.which("opencode") ?? join(homedir(), ".bun", "bin", "opencode");
  const result = Bun.spawnSync([opencode, "api", "get", `/api/session?limit=${limit}`], { stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) return [];
  const parsed = JSON.parse(result.stdout.toString()) as Session[] | { data: Session[] };
  return Array.isArray(parsed) ? parsed : parsed.data;
}
