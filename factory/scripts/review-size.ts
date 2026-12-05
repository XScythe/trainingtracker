// Decides whether a PR gets the light review (a single review round), or, docs only, no agent review at all.
// Usage: bun factory/scripts/review-size.ts <pr-number>   → {"light":bool,"docsOnly":bool,"reason":string}
import { gh, print, readConfig } from "./lib";

const isDocs = (path: string) => path.endsWith(".md") || path.startsWith("docs/");

export function classifyReviewSize(
  pr: { files: string[]; changedLines: number },
  rules: { protectedPaths: string[]; lightMaxChangedLines: number },
): { light: boolean; docsOnly: boolean; reason: string } {
  const touched = pr.files.filter((file) => rules.protectedPaths.some((prefix) => file === prefix || file.startsWith(prefix)));
  if (touched.length > 0) return { light: false, docsOnly: false, reason: `touches protected path ${touched[0]}` };
  if (pr.files.length > 0 && pr.files.every(isDocs)) return { light: true, docsOnly: true, reason: "docs only" };
  if (pr.changedLines <= rules.lightMaxChangedLines) return { light: true, docsOnly: false, reason: `${pr.changedLines} changed lines` };
  return { light: false, docsOnly: false, reason: `${pr.changedLines} changed lines > ${rules.lightMaxChangedLines}` };
}

if (import.meta.main) {
  const number = process.argv[2];
  if (!number) throw new Error("usage: review-size.ts <pr-number>");
  const { repo, autoMerge, review } = readConfig();
  const pr = gh<{ additions: number; deletions: number; files: { path: string }[] }>([
    "pr",
    "view",
    number,
    "--repo",
    repo,
    "--json",
    "additions,deletions,files",
  ]);
  print(
    classifyReviewSize(
      { files: pr.files.map((file) => file.path), changedLines: pr.additions + pr.deletions },
      { protectedPaths: autoMerge.protectedPaths, lightMaxChangedLines: review.lightMaxChangedLines },
    ),
  );
}
