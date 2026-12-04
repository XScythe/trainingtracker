// Blocks a PR that deletes a large part of the repo or carries commits by an unknown author, such as a test
// fixture's scratch commit (#43 merged one that replaced main with four files).
// Usage (CI): bun factory/scripts/pr-guard.ts <base-sha> <head-sha>   exit 1 with the problems, 0 when clean
// Set PR_GUARD_ALLOW_DELETIONS=1 (the `large-deletion-ok` label) to allow an intended mass deletion.
import { readConfig } from "./lib";

type Guard = { maxDeletedFiles: number; maxDeletedShare: number; allowedAuthorEmails: string[] };

export function prGuardProblems(
  pr: { deletedFiles: string[]; baseFileCount: number; authorEmails: string[] },
  guard: Guard,
  allowDeletions = false,
): string[] {
  const problems: string[] = [];
  const share = pr.baseFileCount === 0 ? 0 : pr.deletedFiles.length / pr.baseFileCount;
  if (!allowDeletions && (pr.deletedFiles.length > guard.maxDeletedFiles || share > guard.maxDeletedShare)) {
    problems.push(
      `deletes ${pr.deletedFiles.length} of ${pr.baseFileCount} files (${Math.round(share * 100)}%), e.g. ${pr.deletedFiles.slice(0, 3).join(", ")}. ` +
        "If that is intended, a human adds the `large-deletion-ok` label and re-runs the check.",
    );
  }
  const unknown = [...new Set(pr.authorEmails)].filter((email) => !guard.allowedAuthorEmails.includes(email));
  if (unknown.length > 0) {
    problems.push(
      `has commits by ${unknown.join(", ")}, not an allowed author (factory.json prGuard.allowedAuthorEmails); a test or tool may have committed into the repo`,
    );
  }
  return problems;
}

if (import.meta.main) {
  const [base, head] = process.argv.slice(2);
  if (!base || !head) throw new Error("usage: pr-guard.ts <base-sha> <head-sha>");
  const git = (args: string[]) => {
    const r = Bun.spawnSync(["git", ...args], { stdout: "pipe", stderr: "pipe" });
    if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString()}`);
    return r.stdout.toString().split("\n").filter(Boolean);
  };
  const problems = prGuardProblems(
    {
      deletedFiles: git(["diff", "--diff-filter=D", "--name-only", `${base}...${head}`]),
      baseFileCount: git(["ls-tree", "-r", "--name-only", base]).length,
      authorEmails: git(["log", "--format=%ae", `${base}..${head}`]),
    },
    readConfig().prGuard,
    process.env.PR_GUARD_ALLOW_DELETIONS === "1",
  );
  for (const problem of problems) console.error(`PR guard: ${problem}`);
  if (problems.length === 0) console.log("PR guard: ok");
  process.exit(problems.length === 0 ? 0 : 1);
}
