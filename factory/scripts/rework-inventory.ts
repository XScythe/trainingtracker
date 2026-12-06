// The class inventory a rework posts for its review round, checked before the next reviewer reads the PR.
// A rework that fixes only the named instance makes the verify round report "partially fixed" and costs a round
// (#47, #50, #51, #63, #64); the inventory makes the rework show the whole class was enumerated and closed.
// Usage: bun factory/scripts/rework-inventory.ts <pr-number> <round> <finding-count> <key>
//        → {"ok":bool,"problems":[...],"head":"<the PR head on GitHub>"}, always exit 0 (the workflow reads the JSON)
// The comment answers one review attempt: its marker carries the `key` the workflow minted for that round of that
// run, so an inventory from an earlier attempt (a tt-rereview starts again at round 1) never answers a later one,
// and the full SHA of the pushed head, which must be the head GitHub reports now.
import { gh, print, readConfig } from "./lib";

const REWORK_MARKER = "<!-- factory:rework";
/** `<!-- factory:rework round=<round> key=<key> head=<sha> -->`: the round as the brief names it, the attempt's key, the pushed head. */
const MARKER_LINE = /^<!-- factory:rework round=(.+?) key=(\S+) head=(\S+) -->[ \t]*$/m;
const FULL_SHA = /^[0-9a-f]{40}$/i;
const FINDING_HEADING = /^###[ \t]+Finding\b(.*)$/gm;
const FINDING_NUMBER = /^[ \t]+(\d+)\b/;
const MIN_VARIANTS = 3;

/** The value after `**Label:**` on its line, or undefined. */
const field = (section: string, label: string): string | undefined =>
  new RegExp(`\\*\\*${label}:\\*\\*[ \\t]*(.*)$`, "im").exec(section)?.[1].trim();

type Item = { text: string; sub: Item[] };
// Private-use characters delimit the tokens that stand for a parsed list or item in the rendered text.
const ITEM_TOKEN = /\uE000I(\d+)\uE001/g;
const LIST_TOKEN = /\uE000L(\d+)\uE001/g;

/**
 * The section as Markdown sees it: Bun's own parser decides what a list, an item, a nested list and a continuation
 * line are, whichever bullet, number or indent the rework used. Returns every item with its direct sub-items, and the
 * text outside lists with each list replaced by a token.
 */
function parseLists(section: string): { items: Item[]; body: string; lists: Item[][] } {
  const items: Item[] = [];
  const lists: Item[][] = [];
  const body = Bun.markdown.render(section, {
    paragraph: (children: string) => `${children}\n`,
    listItem: (children: string) => {
      const sub = [...children.matchAll(LIST_TOKEN)].flatMap((m) => lists[Number(m[1])]);
      items.push({ text: children.replace(LIST_TOKEN, "").trim(), sub });
      return `\uE000I${items.length - 1}\uE001`;
    },
    list: (children: string) => {
      lists.push([...children.matchAll(ITEM_TOKEN)].map((m) => items[Number(m[1])]));
      return `\uE000L${lists.length - 1}\uE001`;
    },
  });
  return { items, body, lists };
}

const inlineVariants = (text: string) => text.split(";").filter((v) => v.trim() !== "").length;
const nonEmpty = (list: Item[]) => list.filter((item) => item.text !== "" || item.sub.length > 0).length;

/**
 * Variants: the items of the list under the `**Variants:**` item (one each, whatever is nested deeper), else the
 * `;`-separated text on its line. A label that is a paragraph of its own counts the list right under it.
 */
function variants(section: string): number {
  const { items, body, lists } = parseLists(section);
  const labelled = items.find((item) => item.text.startsWith("Variants:"));
  if (labelled) return labelled.sub.length > 0 ? nonEmpty(labelled.sub) : inlineVariants(labelled.text.replace(/^Variants:/, ""));
  const paragraph = /(?<=^|\n|\uE001)Variants:([^\n\uE000]*)\n*(?:\uE000L(\d+)\uE001)?/.exec(body);
  if (!paragraph) return 0;
  const list = paragraph[2] === undefined ? [] : lists[Number(paragraph[2])];
  return list.length > 0 ? nonEmpty(list) : inlineVariants(paragraph[1]);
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

/** The section numbers must be exactly 1..findings, each once. */
function checkSections(headings: { id: number | null }[], findings: number): string[] {
  const problems: string[] = [];
  if (headings.some((h) => h.id === null)) {
    problems.push("a `### Finding` heading has no number: write `### Finding <n>: …` for finding n");
  }
  const seen = new Map<number, number>();
  for (const { id } of headings) if (id !== null) seen.set(id, (seen.get(id) ?? 0) + 1);
  for (const [id, times] of [...seen].sort((a, b) => a[0] - b[0])) {
    if (id < 1 || id > findings) {
      problems.push(`\`### Finding ${id}\` matches no Blocking finding (there ${findings === 1 ? "is" : "are"} ${findings})`);
    } else if (times > 1) problems.push(`\`### Finding ${id}\` appears twice: one section per Blocking finding`);
  }
  for (let id = 1; id <= findings; id++) {
    if (!seen.has(id)) problems.push(`no \`### Finding ${id}\` section: one per Blocking finding`);
  }
  return problems;
}

/**
 * Checks the newest rework comment for this review attempt (`round` and `key`): it names the exact head GitHub has now
 * (so the rework was pushed) and has one complete `### Finding <n>` section for each of the `findings` Blocking findings.
 */
export function checkInventory(input: { comments: string[]; round: string; key: string; head: string; findings: number }): string[] {
  const marked = input.comments
    .map((body) => body.replace(/\r\n/g, "\n"))
    .map((body) => ({ body, marker: MARKER_LINE.exec(body) }))
    .filter((c) => c.marker !== null && c.marker[1].trim() === input.round.trim() && c.marker[2] === input.key);
  const latest = marked.at(-1);
  if (!latest?.marker) {
    return [
      `no PR comment starting \`${REWORK_MARKER} round=${input.round} key=${input.key} head=<sha> -->\`: post the class inventory (factory/agents/rework/agent.md)`,
    ];
  }
  const problems: string[] = [];
  const sha = latest.marker[3];
  if (!FULL_SHA.test(sha)) {
    problems.push(`the inventory names head ${sha}: write the full 40-character SHA of the commit you pushed (\`git rev-parse HEAD\`)`);
  } else if (sha.toLowerCase() !== input.head.toLowerCase()) {
    problems.push(`the inventory names head ${sha}, but the PR head on GitHub is ${input.head}: push the rework, then post or edit it`);
  }
  const headings = [...latest.body.matchAll(FINDING_HEADING)].map((m) => ({
    index: m.index,
    id: FINDING_NUMBER.exec(m[1])?.[1] === undefined ? null : Number(FINDING_NUMBER.exec(m[1])![1]),
  }));
  problems.push(...checkSections(headings, input.findings));
  for (const [i, heading] of headings.entries()) {
    if (heading.id === null) continue;
    const end = headings[i + 1]?.index ?? latest.body.length;
    problems.push(...checkFinding(latest.body.slice(heading.index, end), `Finding ${heading.id}`));
  }
  return problems;
}

if (import.meta.main) {
  const [number, round, findings, key] = process.argv.slice(2);
  if (!number || !round || !/^\d+$/.test(findings ?? "") || !key) {
    throw new Error("usage: rework-inventory.ts <pr-number> <round> <finding-count> <key>");
  }
  const { repo } = readConfig();
  const head = gh<{ headRefOid: string }>(["pr", "view", number, "--repo", repo, "--json", "headRefOid"]).headRefOid;
  // Every page of comments; `--slurp` wraps the pages in one array (it cannot be combined with `--jq`).
  const pages = gh<{ body: string }[][]>(["api", "--paginate", "--slurp", `repos/${repo}/issues/${number}/comments`]);
  const comments = pages.flat().map((c) => c.body);
  const problems = checkInventory({ comments, round, key, head, findings: Number(findings) });
  print({ ok: problems.length === 0, problems, head });
}
