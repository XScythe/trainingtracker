// Decides whether a PR gets the light review (a single review round), or, docs only, no agent review at all.
// Usage: bun factory/scripts/review-size.ts <pr-number>   → {"light":bool,"docsOnly":bool,"reason":string,"head":sha}
// `head` is the commit the decision is about: the workflow re-runs this whenever the head may have moved.
import { fetchPrFiles, gh, type PrFile, print, readConfig, touchedPaths } from "./lib";

const isDocs = (path: string) => path.endsWith(".md") || path.startsWith("docs/");

export function classifyReviewSize(
  pr: { files: PrFile[]; complete: boolean; changedFiles?: number; changedLines: number },
  rules: { protectedPaths: string[]; lightMaxChangedLines: number },
): { light: boolean; docsOnly: boolean; reason: string } {
  // A truncated list could hide any file: decide nothing from it.
  if (!pr.complete) {
    return { light: false, docsOnly: false, reason: `file list incomplete (${pr.files.length} of ${pr.changedFiles ?? "?"} files)` };
  }
  // Both ends of a rename: moving a protected file into docs/ still touches the protected path.
  const paths = touchedPaths(pr.files);
  const touched = paths.filter((file) => rules.protectedPaths.some((prefix) => file === prefix || file.startsWith(prefix)));
  if (touched.length > 0) return { light: false, docsOnly: false, reason: `touches protected path ${touched[0]}` };
  if (paths.length > 0 && paths.every(isDocs)) return { light: true, docsOnly: true, reason: "docs only" };
  if (pr.changedLines <= rules.lightMaxChangedLines) return { light: true, docsOnly: false, reason: `${pr.changedLines} changed lines` };
  return { light: false, docsOnly: false, reason: `${pr.changedLines} changed lines > ${rules.lightMaxChangedLines}` };
}

if (import.meta.main) {
  const number = process.argv[2];
  if (!number) throw new Error("usage: review-size.ts <pr-number>");
  const { repo, autoMerge, review } = readConfig();
  // The head first: if a push lands while the files are read, the decision is about the older head and gets redone.
  const { head, additions, deletions } = gh<{ head: { sha: string }; additions: number; deletions: number }>([
    "api",
    `repos/${repo}/pulls/${number}`,
    "--jq",
    "{head: .head, additions: .additions, deletions: .deletions}",
  ]);
  const list = fetchPrFiles(repo, number);
  print({
    ...classifyReviewSize(
      { ...list, changedLines: additions + deletions },
      { protectedPaths: autoMerge.protectedPaths, lightMaxChangedLines: review.lightMaxChangedLines },
    ),
    head: head.sha,
  });
}
