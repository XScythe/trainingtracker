// Lists tickets the implementer may start now: open, `ready-for-agent`, unassigned, no open blockers.
// Usage: bun factory/scripts/ready-tickets.ts
import { gh, print, readConfig } from "./lib";

type Ticket = { number: number; url: string; title: string; createdAt: string; assignees: unknown[] };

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

const ready = tickets
  .filter((ticket) => ticket.assignees.length === 0)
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
