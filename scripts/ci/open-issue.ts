import { spawnSync } from "node:child_process";

const LABEL = "needs-triage";
/** Who `github.token` writes as. The repository is public: only this author's issue is ever added to. */
const BOT = "github-actions[bot]";

export type Gh = (args: string[], input?: string) => string;
type Listed = { number: number; title: string; pull_request?: unknown };

/** Runs the GitHub CLI; it needs GH_TOKEN and GH_REPO. */
export const runGh: Gh = (args, input) => {
  const r = spawnSync("gh", args, { encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`gh ${args.join(" ")}: ${r.stderr || r.error?.message}`);
  return r.stdout;
};

/** Opens a workflow's issue with this title, or adds a comment to it while it is open. */
export function openOrComment(title: string, body: string, gh: Gh): void {
  // The list itself, not a search, whose results lag behind a new issue.
  const query = `state=open&creator=${encodeURIComponent(BOT)}&per_page=100`;
  const open = (JSON.parse(gh(["api", "--paginate", "--slurp", `repos/{owner}/{repo}/issues?${query}`])) as Listed[][])
    .flat()
    .find((issue) => issue.title === title && !issue.pull_request);
  if (open) gh(["issue", "comment", String(open.number), "--body-file", "-"], body);
  else gh(["issue", "create", "--title", title, "--label", LABEL, "--body-file", "-"], body);
}
