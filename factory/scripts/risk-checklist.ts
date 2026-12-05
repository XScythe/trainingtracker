// The deterministic half of the auto-merge decision. The risk agent only runs after this.
// Usage: bun factory/scripts/risk-checklist.ts <pr-number>
import { fetchPrFiles, gh, print, readConfig, touchedPaths } from "./lib";
import { prGuardProblems } from "./pr-guard";

type Pr = {
  additions: number;
  deletions: number;
  isDraft: boolean;
  statusCheckRollup: { conclusion?: string | null; state?: string | null }[];
};

const number = process.argv[2];
if (!number) throw new Error("usage: risk-checklist.ts <pr-number>");

const { repo, autoMerge, prGuard } = readConfig();
const pr = gh<Pr>(["pr", "view", number, "--repo", repo, "--json", "additions,deletions,isDraft,statusCheckRollup"]);

const changedLines = pr.additions + pr.deletions;
const api = <T>(path: string) => gh<T[][]>(["api", "--paginate", "--slurp", path]).flat();
// The whole diff with both ends of every rename (`gh pr view --json files` stops at 100 files and drops rename sources).
const fileList = fetchPrFiles(repo, number);
const deletedFiles = fileList.files.filter((file) => file.status === "removed").map((file) => file.path);
const authorEmails = api<{ commit: { author: { email: string } } }>(`repos/${repo}/pulls/${number}/commits?per_page=100`).map(
  (c) => c.commit.author.email,
);
const baseFileCount = gh<{ tree: { type: string }[] }>(["api", `repos/${repo}/git/trees/main?recursive=1`]).tree.filter(
  (entry) => entry.type === "blob",
).length;
const guardProblems = prGuardProblems({ deletedFiles, baseFileCount, authorEmails }, prGuard);
const protectedTouched = touchedPaths(fileList.files).filter((path) =>
  autoMerge.protectedPaths.some((prefix) => path === prefix || path.startsWith(prefix)),
);
const failingChecks = pr.statusCheckRollup.filter((check) => {
  const outcome = (check.conclusion ?? check.state ?? "").toUpperCase();
  return !["SUCCESS", "NEUTRAL", "SKIPPED"].includes(outcome);
}).length;

const reasons = [
  ...(fileList.complete ? [] : [`file list incomplete (${fileList.files.length} of ${fileList.changedFiles} files)`]),
  ...guardProblems.map((problem) => `PR guard: ${problem}`),
  ...(changedLines > autoMerge.maxChangedLines ? [`${changedLines} changed lines > ${autoMerge.maxChangedLines}`] : []),
  ...protectedTouched.map((path) => `touches protected path ${path}`),
  ...(failingChecks > 0 ? [`${failingChecks} check(s) not green`] : []),
  ...(pr.statusCheckRollup.length === 0 ? ["no checks reported"] : []),
  ...(pr.isDraft ? ["PR is a draft"] : []),
];

print({
  eligible: reasons.length === 0,
  changedLines,
  deletedFiles: deletedFiles.length,
  guardProblems,
  protectedTouched,
  failingChecks,
  reasons,
});
