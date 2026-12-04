// The deterministic half of the auto-merge decision. The risk agent only runs after this.
// Usage: bun factory/scripts/risk-checklist.ts <pr-number>
import { gh, print, readConfig } from "./lib";

type Pr = {
  additions: number;
  deletions: number;
  isDraft: boolean;
  files: { path: string }[];
  statusCheckRollup: { conclusion?: string | null; state?: string | null }[];
};

const number = process.argv[2];
if (!number) throw new Error("usage: risk-checklist.ts <pr-number>");

const { repo, autoMerge } = readConfig();
const pr = gh<Pr>([
  "pr", "view", number, "--repo", repo, "--json", "additions,deletions,isDraft,files,statusCheckRollup",
]);

const changedLines = pr.additions + pr.deletions;
const protectedTouched = pr.files
  .map((file) => file.path)
  .filter((path) => autoMerge.protectedPaths.some((prefix) => path === prefix || path.startsWith(prefix)));
const failingChecks = pr.statusCheckRollup.filter((check) => {
  const outcome = (check.conclusion ?? check.state ?? "").toUpperCase();
  return !["SUCCESS", "NEUTRAL", "SKIPPED"].includes(outcome);
}).length;

const reasons = [
  ...(changedLines > autoMerge.maxChangedLines ? [`${changedLines} changed lines > ${autoMerge.maxChangedLines}`] : []),
  ...protectedTouched.map((path) => `touches protected path ${path}`),
  ...(failingChecks > 0 ? [`${failingChecks} check(s) not green`] : []),
  ...(pr.statusCheckRollup.length === 0 ? ["no checks reported"] : []),
  ...(pr.isDraft ? ["PR is a draft"] : []),
];

print({ eligible: reasons.length === 0, changedLines, protectedTouched, failingChecks, reasons });
