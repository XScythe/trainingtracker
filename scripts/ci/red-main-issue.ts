// Says on GitHub that a run on main failed: nobody watches a scheduled run or a push to main, and a red one went unseen for days.
// Opens one issue per workflow, and adds a comment to it while it is open.
// Usage: bun scripts/ci/red-main-issue.ts   (in a job with `issues: write`; GH_TOKEN, GH_REPO and the GITHUB_* run variables)
import { spawnSync } from "node:child_process";

const LABEL = "needs-triage";
/** Who `github.token` writes as. The repository is public: only this author's issue is ever added to. */
const BOT = "github-actions[bot]";

export type Gh = (args: string[], input?: string) => string;
type Run = { workflow: string; id: string; event: string; commit: string; url: string };
type Listed = { number: number; title: string; pull_request?: unknown };
type Job = { name: string; conclusion: string | null; html_url: string };

export function reportRedRun(run: Run, gh: Gh): void {
  const pages = JSON.parse(gh(["api", "--paginate", "--slurp", `repos/{owner}/{repo}/actions/runs/${run.id}/jobs?per_page=100`])) as {
    jobs: Job[];
  }[];
  const failed = pages.flatMap((page) => page.jobs).filter((job) => job.conclusion && !["success", "skipped"].includes(job.conclusion));
  const body = [
    `The \`${run.workflow}\` run on main failed ([run](${run.url}), started by \`${run.event}\`, commit ${run.commit.slice(0, 7)}).`,
    "",
    ...failed.map((job) => `- [${job.name}](${job.html_url}): ${job.conclusion}`),
    "",
    `\`gh run view ${run.id} --log-failed\` prints the logs. Close this issue once main is green: the next failure opens a new one.`,
  ].join("\n");
  const title = `CI is red on main: ${run.workflow}`;
  // The list itself, not a search, whose results lag behind a new issue.
  const query = `state=open&creator=${encodeURIComponent(BOT)}&per_page=100`;
  const open = (JSON.parse(gh(["api", "--paginate", "--slurp", `repos/{owner}/{repo}/issues?${query}`])) as Listed[][])
    .flat()
    .find((issue) => issue.title === title && !issue.pull_request);
  if (open) gh(["issue", "comment", String(open.number), "--body-file", "-"], body);
  else gh(["issue", "create", "--title", title, "--label", LABEL, "--body-file", "-"], body);
}

if (import.meta.main) {
  const { GITHUB_WORKFLOW = "", GITHUB_RUN_ID = "", GITHUB_EVENT_NAME = "", GITHUB_SHA = "" } = process.env;
  const url = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;
  reportRedRun({ workflow: GITHUB_WORKFLOW, id: GITHUB_RUN_ID, event: GITHUB_EVENT_NAME, commit: GITHUB_SHA, url }, (args, input) => {
    const r = spawnSync("gh", args, { encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) throw new Error(`gh ${args.join(" ")}: ${r.stderr || r.error?.message}`);
    return r.stdout;
  });
}
