// Mechanical PR body rules from CODING_STANDARDS.md and the `pr` skill, checked before a reviewer reads the PR.
// Usage: bun factory/scripts/pr-body-check.ts <pr-number>   → {"ok":bool,"problems":[...]}, always exit 0 (the workflow reads the JSON)
//        bun factory/scripts/pr-body-check.ts --local <body-file>   (before a PR exists: current branch, files changed against
//        origin/main; exits 1 on problems, so `pr-body-check --local body.md && gh pr create` never opens a failing body)
import { gh, print, readConfig } from "./lib";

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

const CLOSES = /\bcloses\s+#(\d+)\b/gi;
const NO_TICKET = /^No ticket:\s*\S/m;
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

export function checkPrBody(pr: { body: string; branch: string; files: string[]; packageJson?: { base: string; head: string } }): string[] {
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
  // Factory changes and dependency bumps have no ticket; any other PR links one or says why it has none.
  const ticketless = pr.files.some((file) => file.startsWith("factory/")) || pr.branch.startsWith("dependabot/");
  if (!ticket && !ticketless && closed.length === 0 && !NO_TICKET.test(body)) {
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
  const files = git(["diff", "--name-only", "origin/main...HEAD"]).split("\n").filter(Boolean);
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
  const pr = gh<{ body: string; headRefName: string; files: { path: string }[]; baseRefName: string; headRefOid: string }>([
    "pr",
    "view",
    number,
    "--repo",
    repo,
    "--json",
    "body,headRefName,files,baseRefName,headRefOid",
  ]);
  const files = pr.files.map((file) => file.path);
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
  const problems = checkPrBody({ body: pr.body, branch: pr.headRefName, files, packageJson });
  print({ ok: problems.length === 0, problems });
}
