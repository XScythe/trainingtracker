// Mechanical PR body rules from CODING_STANDARDS.md and the `pr` skill, checked before a reviewer reads the PR.
// Usage: bun factory/scripts/pr-body-check.ts <pr-number>   → {"ok":bool,"problems":[...]}, always exit 0
import { gh, print, readConfig } from "./lib";

// A PR touching these paths names the area in its first line (CODING_STANDARDS.md, "Pull requests").
const FLAGGED_AREAS: { area: string; paths: string[]; words: RegExp }[] = [
  { area: "the factory", paths: ["factory/"], words: /factory/i },
  { area: "CI", paths: [".github/"], words: /\bCI\b|GitHub Actions|\.github/i },
  { area: "the schema or migrations", paths: ["drizzle/", "src/db/schema", "src/db/migrations", "src/data/schema", "src/data/migrations"], words: /schema|migration/i },
  { area: "the Backup format", paths: ["src/backup/"], words: /backup/i },
  { area: "dependencies", paths: ["package.json", "bun.lock"], words: /dependenc|package\.json|bun\.lock/i },
];

const CLOSES = /\b(?:closes|fixes|resolves)\s+#(\d+)\b/gi;

export function checkPrBody(pr: { body: string; branch: string; files: string[] }): string[] {
  const problems: string[] = [];
  const body = pr.body.replace(/\r\n/g, "\n");

  for (const heading of ["## Summary", "## Evidence", "## Merge Danger"]) {
    if (!new RegExp(`^${heading}\\s*$`, "m").test(body)) problems.push(`missing the \`${heading}\` section (pr skill template)`);
  }
  if (!/\*\*Before:\*\*/.test(body) || !/\*\*After:\*\*/.test(body)) {
    problems.push("Evidence needs a **Before:** and an **After:**, each an observed result (pr skill)");
  }
  if (!/\*\*Door:\*\*\s*(one-way|two-way)/i.test(body)) problems.push("Merge Danger needs `**Door:** one-way` or `**Door:** two-way`");
  if (!/\*\*Blast Radius:\*\*\s*\S/.test(body)) problems.push("Merge Danger needs a `**Blast Radius:**`");

  const ticket = /^factory\/issue-(\d+)-/.exec(pr.branch)?.[1];
  const closed = [...body.matchAll(CLOSES)].map((match) => match[1]);
  if (ticket && !closed.includes(ticket)) problems.push(`a ticket PR links its issue: add \`Closes #${ticket}\``);

  // The first line that is not just "Closes #n".
  const firstLine = body.split("\n").map((line) => line.trim()).find((line) => line !== "" && !/^(?:closes|fixes|resolves)\s+#\d+\.?$/i.test(line)) ?? "";
  for (const { area, paths, words } of FLAGGED_AREAS) {
    const touched = pr.files.filter((file) => paths.some((path) => file === path || file.startsWith(path)));
    if (touched.length > 0 && !words.test(firstLine)) {
      problems.push(`touches ${area} (${touched.slice(0, 3).join(", ")}${touched.length > 3 ? ", …" : ""}), so the body's first line must say so`);
    }
  }
  return problems;
}

if (import.meta.main) {
  const number = process.argv[2];
  if (!number) throw new Error("usage: pr-body-check.ts <pr-number>");
  const { repo } = readConfig();
  const pr = gh<{ body: string; headRefName: string; files: { path: string }[] }>([
    "pr", "view", number, "--repo", repo, "--json", "body,headRefName,files",
  ]);
  const problems = checkPrBody({ body: pr.body, branch: pr.headRefName, files: pr.files.map((file) => file.path) });
  print({ ok: problems.length === 0, problems });
}
