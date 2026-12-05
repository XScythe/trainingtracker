// Mechanical PR body rules from CODING_STANDARDS.md and the `pr` skill, checked before a reviewer reads the PR.
// Usage: bun factory/scripts/pr-body-check.ts <pr-number>   → {"ok":bool,"problems":[...]}, always exit 0 (the workflow reads the JSON)
//        bun factory/scripts/pr-body-check.ts --local <body-file>   (before a PR exists: current branch, files changed against
//        origin/main; exits 1 on problems, so `pr-body-check --local body.md && gh pr create` never opens a failing body)
import { fetchPrFiles, gh, print, readConfig, touchedPaths } from "./lib";

// A PR touching these paths names the area in its first line (CODING_STANDARDS.md, "Pull requests").
const FLAGGED_AREAS: { area: string; paths: string[]; words: RegExp }[] = [
  { area: "the factory", paths: ["factory/"], words: /factory/i },
  { area: "CI", paths: [".github/"], words: /\bCI\b|GitHub Actions|\.github/i },
  {
    area: "the schema or migrations",
    paths: ["drizzle/", "src/db/schema", "src/db/migrations", "src/data/schema", "src/data/migrations"],
    words: /schema|migration/i,
  },
  { area: "the Backup format", paths: ["src/backup/"], words: /backup/i },
  { area: "dependencies", paths: ["bun.lock"], words: /dependenc|bun\.lock/i },
];

// A ticket link is a line of its own: `Closes #n`, or `No ticket: <reason>` with the reason on that same line.
// `[ \t]` and not `\s`, so a blank `No ticket:` cannot borrow the next line (a heading) as its reason.
const CLOSES_LINE = /^[ \t]*(?:[-*][ \t]+)?closes:?[ \t]+#(\d+)[ \t]*\.?[ \t]*$/gim;
const NO_TICKET_LINE = /^[ \t]*(?:[-*][ \t]+)?No ticket:[ \t]*[^\s<]/m;
const FIRST_LINE = "the body's first line (the text above `## Summary`)";
const DEPENDENCY_WORDS = /dependenc|package\.json|bun\.lock/i;
const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
  "overrides",
  "resolutions",
  "trustedDependencies",
];

function dependenciesChanged(base: string, head: string): boolean {
  try {
    const before = JSON.parse(base);
    const after = JSON.parse(head);
    return DEPENDENCY_FIELDS.some((field) => JSON.stringify(before[field] ?? null) !== JSON.stringify(after[field] ?? null));
  } catch {
    return true;
  }
}

/**
 * The body as GitHub renders its text: no HTML comments (an unclosed one hides the rest), no fenced or inline code.
 * A `Closes #n` there links nothing, so it cannot count as one.
 */
function renderedText(body: string): string {
  return body
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?(?:^[ \t]*\1[^\n]*$|(?![\s\S]))/gm, "")
    .replace(/`[^`\n]*`/g, "");
}

/** Issue numbers the body closes: standalone `Closes #n` lines, outside comments and code. */
function closedIssues(body: string): string[] {
  return [...renderedText(body.replace(/\r\n/g, "\n")).matchAll(CLOSES_LINE)].map((match) => match[1]);
}

export function checkPrBody(pr: {
  body: string;
  branch: string;
  files: string[];
  packageJson?: { base: string; head: string };
  /** PR mode: the issues GitHub itself says this PR closes. A line GitHub does not link is no ticket link. */
  githubCloses?: string[];
}): string[] {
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
  const closed = closedIssues(body).filter((n) => pr.githubCloses === undefined || pr.githubCloses.includes(n));
  if (ticket && !closed.includes(ticket)) problems.push(`a ticket PR links its issue: add \`Closes #${ticket}\``);
  // Factory changes and dependency bumps have no ticket; any other PR links one or says why it has none.
  const ticketless = pr.files.some((file) => file.startsWith("factory/")) || pr.branch.startsWith("dependabot/");
  if (!ticket && !ticketless && closed.length === 0 && !NO_TICKET_LINE.test(renderedText(body))) {
    problems.push("links no ticket: add `Closes #n`, or a `No ticket: <reason>` line for a chore nobody filed a ticket for");
  }

  const firstLine =
    body
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line !== "") ?? "";
  if (pr.packageJson && dependenciesChanged(pr.packageJson.base, pr.packageJson.head) && !DEPENDENCY_WORDS.test(firstLine)) {
    problems.push(`changes dependencies in package.json, so ${FIRST_LINE} must say so`);
  }
  for (const { area, paths, words } of FLAGGED_AREAS) {
    const touched = pr.files.filter((file) => paths.some((path) => file === path || file.startsWith(path)));
    if (touched.length > 0 && !words.test(firstLine)) {
      problems.push(`touches ${area} (${touched.slice(0, 3).join(", ")}${touched.length > 3 ? ", …" : ""}), so ${FIRST_LINE} must say so`);
    }
  }
  return problems;
}

if (import.meta.main && process.argv[2] === "--local") {
  const file = process.argv[3];
  if (!file) throw new Error("usage: pr-body-check.ts --local <body-file>");
  const git = (args: string[]) =>
    Bun.spawnSync(["git", ...args], { stdout: "pipe" })
      .stdout.toString()
      .trim();
  // `--no-renames`: a rename lists both its paths, so a move out of factory/ still counts as touching it.
  const files = git(["diff", "--name-only", "--no-renames", "origin/main...HEAD"]).split("\n").filter(Boolean);
  const base = git(["merge-base", "origin/main", "HEAD"]);
  const packageJson = files.includes("package.json")
    ? { base: git(["show", `${base}:package.json`]), head: git(["show", "HEAD:package.json"]) }
    : undefined;
  const problems = checkPrBody({ body: await Bun.file(file).text(), branch: git(["branch", "--show-current"]), files, packageJson });
  print({ ok: problems.length === 0, problems });
  process.exit(problems.length === 0 ? 0 : 1);
}

if (import.meta.main) {
  const number = process.argv[2];
  if (!number) throw new Error("usage: pr-body-check.ts <pr-number>");
  const { repo } = readConfig();
  const pr = gh<{
    body: string;
    headRefName: string;
    baseRefName: string;
    headRefOid: string;
    closingIssuesReferences: { number: number }[];
  }>(["pr", "view", number, "--repo", repo, "--json", "body,headRefName,baseRefName,headRefOid,closingIssuesReferences"]);
  // The whole diff with both ends of every rename; `--json files` stops at 100 and drops rename sources.
  const fileList = fetchPrFiles(repo, number);
  const files = touchedPaths(fileList.files);
  const mergeBase = Bun.spawnSync(
    ["gh", "api", `repos/${repo}/compare/${pr.baseRefName}...${pr.headRefOid}`, "--jq", ".merge_base_commit.sha"],
    { stdout: "pipe", stderr: "pipe" },
  )
    .stdout.toString()
    .trim();
  const raw = (ref: string) =>
    Bun.spawnSync(["gh", "api", "-H", "Accept: application/vnd.github.raw", `repos/${repo}/contents/package.json?ref=${ref}`], {
      stdout: "pipe",
      stderr: "pipe",
    }).stdout.toString();
  const packageJson = files.includes("package.json") ? { base: raw(mergeBase || pr.baseRefName), head: raw(pr.headRefOid) } : undefined;
  const problems = checkPrBody({
    body: pr.body,
    branch: pr.headRefName,
    files,
    packageJson,
    githubCloses: pr.closingIssuesReferences.map((issue) => String(issue.number)),
  });
  if (!fileList.complete) {
    problems.push(`GitHub listed ${fileList.files.length} of ${fileList.changedFiles} changed files, so the area rules cannot be checked`);
  }
  print({ ok: problems.length === 0, problems });
}
