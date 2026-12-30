// Says on GitHub that a run on main failed: nobody watches a scheduled run or a push to main, and a red one went unseen for days.
// Opens one issue per workflow, and adds a comment to it while it is open.
// Usage: bun scripts/ci/red-main-issue.ts   (in a job with `issues: write`; GH_TOKEN, GH_REPO and the GITHUB_* run variables)
import { type Gh, openOrComment, runGh } from "./open-issue";

type Run = { workflow: string; id: string; event: string; commit: string; url: string };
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
  openOrComment(`CI is red on main: ${run.workflow}`, body, gh);
}

if (import.meta.main) {
  const { GITHUB_WORKFLOW = "", GITHUB_RUN_ID = "", GITHUB_EVENT_NAME = "", GITHUB_SHA = "" } = process.env;
  const url = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;
  reportRedRun({ workflow: GITHUB_WORKFLOW, id: GITHUB_RUN_ID, event: GITHUB_EVENT_NAME, commit: GITHUB_SHA, url }, runGh);
}
