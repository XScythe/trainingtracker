// The class inventory a rework posts for its review round, checked before the next reviewer reads the PR.
// A rework that fixes only the named instance makes the verify round report "partially fixed" and costs a round
// (#47, #50, #51, #63, #64); the inventory makes the rework show the whole class was enumerated and closed.
// Usage: bun factory/scripts/rework-inventory.ts <pr-number> <round> [<finding-count>]
//        → {"ok":bool,"problems":[...]}, always exit 0 (the workflow reads the JSON)
import { gh, print, readConfig } from "./lib";

const REWORK_MARKER = "<!-- factory:rework";
/** `<!-- factory:rework round=<round> head=<sha> -->`: the round as the brief names it (`2`, `CI 1.1`), the pushed head. */
const MARKER_LINE = /^<!-- factory:rework round=(.+?) head=([0-9a-f]{7,40}) -->[ \t]*$/m;
const FINDING_HEADING = /^###[ \t]+Finding\b.*$/gm;
const MIN_VARIANTS = 3;

/** The value after `**Label:**` on its line, or undefined. */
const field = (section: string, label: string): string | undefined =>
  new RegExp(`\\*\\*${label}:\\*\\*[ \\t]*(.*)$`, "im").exec(section)?.[1].trim();

/** Variants: `;`-separated on the line, or a nested list under it (any deeper-indented `-`/`*` items). */
function variants(section: string): number {
  const match = /^([ \t]*)[-*]?[ \t]*\*\*Variants:\*\*[ \t]*(.*)$/im.exec(section);
  if (!match) return 0;
  const inline = match[2]
    .split(";")
    .map((v) => v.trim())
    .filter(Boolean).length;
  const indent = match[1].length;
  let nested = 0;
  for (const line of section
    .slice(match.index + match[0].length)
    .split("\n")
    .slice(1)) {
    const item = /^([ \t]*)[-*][ \t]+\S/.exec(line);
    if (!item || item[1].length <= indent) {
      if (line.trim() === "") continue;
      break;
    }
    nested++;
  }
  return Math.max(inline, nested);
}

/** Problems with one `### Finding` section; `label` names it in the messages. */
function checkFinding(section: string, label: string): string[] {
  const problems: string[] = [];
  if (!field(section, "Rule")) problems.push(`${label}: no \`**Rule:**\` (the broken rule, not the example)`);
  const enumerated = field(section, "Enumerated by");
  if (!enumerated || !/`[^`]+`/.test(enumerated)) {
    problems.push(`${label}: \`**Enumerated by:**\` must give the command that listed every case, in backticks`);
  }
  const found = field(section, "Found");
  const fixed = field(section, "Fixed");
  const count = (value: string | undefined) => (value === undefined ? undefined : /^(\d+)/.exec(value)?.[1]);
  if (count(found) === undefined) problems.push(`${label}: \`**Found:**\` must start with the number of cases the command listed`);
  if (count(fixed) === undefined) problems.push(`${label}: \`**Fixed:**\` must start with the number of cases fixed`);
  else if (count(found) !== undefined && count(found) !== count(fixed)) {
    problems.push(`${label}: Found ${count(found)} but Fixed ${count(fixed)}: fix every case, or dispute the rest on the PR`);
  }
  if (variants(section) < MIN_VARIANTS) {
    problems.push(`${label}: \`**Variants:**\` needs at least ${MIN_VARIANTS} variants the reviewer did not name, each added as a test`);
  }
  return problems;
}

/**
 * Checks the newest rework comment for `round`: it names the head GitHub now has (so the rework was pushed) and has a
 * complete `### Finding` section per Blocking finding.
 */
export function checkInventory(input: { comments: string[]; round: string; head: string; findings?: number }): string[] {
  const marked = input.comments
    .map((body) => body.replace(/\r\n/g, "\n"))
    .map((body) => ({ body, marker: MARKER_LINE.exec(body) }))
    .filter((c) => c.marker !== null && c.marker[1].trim() === input.round.trim());
  const latest = marked.at(-1);
  if (!latest?.marker) {
    return [
      `no PR comment starting \`${REWORK_MARKER} round=${input.round} head=<sha> -->\`: post the class inventory (factory/agents/rework/agent.md)`,
    ];
  }
  const problems: string[] = [];
  const sha = latest.marker[2];
  if (!input.head.startsWith(sha)) {
    problems.push(`the inventory names head ${sha}, but the PR head is ${input.head.slice(0, 12)}: push the rework, then post or edit it`);
  }
  const headings = [...latest.body.matchAll(FINDING_HEADING)];
  if (headings.length === 0) problems.push("the inventory has no `### Finding` section");
  if (input.findings !== undefined && headings.length < input.findings) {
    problems.push(`the inventory has ${headings.length} \`### Finding\` sections for ${input.findings} Blocking findings: one per finding`);
  }
  for (const [i, heading] of headings.entries()) {
    const end = headings[i + 1]?.index ?? latest.body.length;
    problems.push(...checkFinding(latest.body.slice(heading.index, end), `Finding section ${i + 1}`));
  }
  return problems;
}

if (import.meta.main) {
  const [number, round, findings] = process.argv.slice(2);
  if (!number || !round) throw new Error("usage: rework-inventory.ts <pr-number> <round> [<finding-count>]");
  const { repo } = readConfig();
  const head = gh<{ headRefOid: string }>(["pr", "view", number, "--repo", repo, "--json", "headRefOid"]).headRefOid;
  // Every page of comments; `--slurp` wraps the pages in one array (it cannot be combined with `--jq`).
  const pages = gh<{ body: string }[][]>(["api", "--paginate", "--slurp", `repos/${repo}/issues/${number}/comments`]);
  const comments = pages.flat().map((c) => c.body);
  const problems = checkInventory({ comments, round, head, findings: findings === undefined ? undefined : Number(findings) });
  print({ ok: problems.length === 0, problems });
}
