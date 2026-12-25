// Lists tickets the implementer may start now: open, `ready-for-agent`, unassigned, no open blockers, and not
// backing off after implement runs that failed in a row. Lists none while the host is overloaded (`host.ts`).
// Usage: bun factory/scripts/ready-tickets.ts
import { readHost } from "./host";
import { factoryDir, gh, print, readConfig, runIn } from "./lib";

type Ticket = { number: number; url: string; title: string; createdAt: string; assignees: unknown[] };

/** The fields of a `t3 workflow list --json` row that the back-off reads. */
export type ImplementRun = {
  workflow: string;
  status: string;
  detail: string | null;
  subject: { url?: string } | null;
  startedAt: string;
  endedAt: string | null;
};

const BASE_DELAY_MS = 10 * 60 * 1000;
const MAX_DELAY_MS = 4 * 60 * 60 * 1000;

/**
 * When a ticket may next be started, or null when it may start now. Each implement run that failed in a row doubles
 * the wait after the last failure: 10 minutes (one dispatch tick), 20, 40 and so on up to 4 hours. A usage limit or
 * an outage then costs a handful of dead threads and worktrees instead of one every tick. Escalations and runs that
 * opened a PR end the streak, since only failures say the next attempt is likely to fail too.
 */
export function backoffUntil(ticketUrl: string, runs: readonly ImplementRun[]): Date | null {
  const failed = (run: ImplementRun) => run.status === "stopped" && (run.detail ?? "").startsWith("implementer failed");
  const mine = runs
    .filter((run) => run.workflow === "tt-implement" && run.subject?.url === ticketUrl)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  let streak = 0;
  while (streak < mine.length && failed(mine[streak])) streak += 1;
  const last = mine[0];
  if (streak === 0 || last?.endedAt == null) return null;
  const delay = Math.min(BASE_DELAY_MS * 2 ** (streak - 1), MAX_DELAY_MS);
  return new Date(Date.parse(last.endedAt) + delay);
}

/** T3's workflow runs, or none when `t3` fails: a broken listing must not stop dispatch. */
function implementRuns(): ImplementRun[] {
  const listed = runIn(factoryDir, ["t3", "workflow", "list", "--json"]);
  try {
    if (listed.ok) return JSON.parse(listed.out) as ImplementRun[];
  } catch {
    // Not JSON: reported below, like a failed command.
  }
  console.error(`ready-tickets: t3 workflow list failed, so no back-off applies: ${listed.err || listed.out}`);
  return [];
}

const overloaded = import.meta.main ? readHost()?.overloaded : null;
if (overloaded) {
  console.error(`ready-tickets: the host is overloaded (${overloaded}), so no ticket starts this tick`);
  print([]);
} else if (import.meta.main) {
  const { repo } = readConfig();
  const tickets = gh<Ticket[]>([
    "issue",
    "list",
    "--repo",
    repo,
    "--state",
    "open",
    "--label",
    "ready-for-agent",
    "--limit",
    "100",
    "--json",
    "number,url,title,createdAt,assignees",
  ]);
  const runs = implementRuns();
  const now = new Date();

  const ready = tickets
    .filter((ticket) => ticket.assignees.length === 0)
    .filter((ticket) => {
      const until = backoffUntil(ticket.url, runs);
      if (until !== null && until > now) {
        console.error(`ready-tickets: #${ticket.number} backs off until ${until.toISOString()} after failed implement runs`);
        return false;
      }
      return true;
    })
    .filter((ticket) => {
      const blockers = gh<number | null>([
        "api",
        `repos/${repo}/issues/${ticket.number}`,
        "--jq",
        ".issue_dependencies_summary.blocked_by // 0",
      ]);
      return (blockers ?? 0) === 0;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(({ number, url, title }) => ({ number, url, title }));

  print(ready);
}
