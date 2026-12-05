// Static checks on the factory's T3 workflow files, for mistakes T3 only reports once a run reaches them.
// Usage: bun factory/scripts/check-workflows.ts [file...]   (defaults to factory/workflows/*.ts)
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { factoryDir } from "./lib";

const T3_NAMES = new Set([
  "workflow",
  "step",
  "agent",
  "ask",
  "wait",
  "sleep",
  "title",
  "tags",
  "subject",
  "stop",
  "skip",
  "invoke",
  "within",
  "store",
  "signal",
  "signalAll",
  "start",
  "runs",
  "cancel",
  "issues",
  "pullRequests",
  "every",
  "daily",
  "webhook",
  "Tick",
  "WebhookRequest",
  "Issue",
  "IssueDetail",
  "PullRequest",
  "PullRequestStanding",
]);

// Primitives that journal under the name they are given, so two of them in one run must not share it.
export const NAMED_CALL =
  /(?<![\w$.])(pullRequests\.wait|step\.try|agent\.try|step|agent|ask|wait|sleep|invoke)\(\s*(["'`])((?:(?!\2)[^\\]|\\.)*)\2/g;

type Call = { primitive: string; name: string; line: number };
type Chunk = { id: string | null; text: string; startLine: number; calls: Call[] };

// Each `${` up to the first `}` stands for one or more characters, written `*`.
export const INTERPOLATION = /\$\{[^}]*\}/g;
const pattern = (name: string) => name.replace(INTERPOLATION, "*");
const matcher = (name: string) =>
  new RegExp(
    `^${name
      .split("*")
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join(".+")}$`,
  );
const sample = (name: string) => name.replace(/\*/g, "1");
const collide = (a: string, b: string) => a === b || matcher(a).test(sample(b)) || matcher(b).test(sample(a));

export const WHOLE_LINE_COMMENT = /^\s*\/\//;
const withoutComments = (source: string) =>
  source
    .split("\n")
    .map((line) => (WHOLE_LINE_COMMENT.test(line) ? "" : line))
    .join("\n");

function callsIn(text: string, startLine: number): Call[] {
  const calls: Call[] = [];
  for (const match of text.matchAll(NAMED_CALL)) {
    const line = startLine + text.slice(0, match.index).split("\n").length - 1;
    const name = pattern(match[3]);
    calls.push({ primitive: match[1], name, line });
    if (match[1] === "invoke") calls.push({ primitive: "invoke", name: `${name}/start`, line });
  }
  return calls;
}

// Top-level statements, split at lines that start in column 0 and do not close an earlier one.
export const STATEMENT_START = /^[^\s})\]]/;
// A statement's name, when it declares one: a helper's, if the statement registers no workflow.
export const DECLARATION = /^(?:export\s+)?(?:const|let|function)\s+(\w+)/;
// A statement registers a workflow when its text calls `workflow(` directly.
export const REGISTRATION = /(?<![\w$.])workflow\(/;
// A root or helper names a helper when its text has the helper's name as a whole word.
export const reference = (name: string) => new RegExp(`(?<![\\w$.])${name}(?![\\w$])`);
// The first `const { … } = T3;` lists the names taken from T3.
export const BINDING = /const\s*\{([^}]*)\}\s*=\s*T3\s*;/;
// A T3 name counts as used when spelled `name(` or `name.member(`, or, capitalised, as a whole word.
export const usedAs = (name: string) =>
  /^[A-Z]/.test(name) ? new RegExp(`(?<![\\w$.'"\`])${name}(?![\\w$])`) : new RegExp(`(?<![\\w$.])${name}(?:\\.\\w+)?\\(`);
// …unless the file declares the name itself.
export const shadowedBy = (name: string) => new RegExp(`(?:const|let|function)\\s+${name}\\b`);

function chunksOf(source: string): Chunk[] {
  const lines = source.split("\n");
  const chunks: Chunk[] = [];
  let current: string[] = [];
  let startLine = 1;
  const flush = () => {
    const text = current.join("\n");
    const id = DECLARATION.exec(text)?.[1] ?? null;
    if (text.trim() !== "") chunks.push({ id, text, startLine, calls: callsIn(text, startLine) });
  };
  for (const [index, line] of lines.entries()) {
    if (STATEMENT_START.test(line) && current.length > 0) {
      flush();
      current = [];
      startLine = index + 1;
    }
    current.push(line);
  }
  flush();
  return chunks;
}

export function checkWorkflowSource(raw: string): string[] {
  const source = withoutComments(raw);
  const problems: string[] = [];

  const destructured = BINDING.exec(source);
  const taken = new Set(
    (destructured?.[1] ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean),
  );
  for (const name of taken) {
    if (!T3_NAMES.has(name)) problems.push(`T3 has no \`${name}\`; remove it from \`const { … } = T3\``);
  }
  for (const name of T3_NAMES) {
    if (taken.has(name)) continue;
    const used = usedAs(name).test(source);
    const shadowed = shadowedBy(name).test(source);
    if (used && !shadowed) problems.push(`\`${name}\` is used but not taken from T3; add it to \`const { … } = T3\``);
  }

  const chunks = chunksOf(source);
  const definesWorkflow = (chunk: Chunk) => REGISTRATION.test(chunk.text);
  // A workflow handle passed to `start` or `invoke` runs as its own run, so only plain helpers share a run's names.
  const helpers = chunks.filter((chunk) => chunk.id !== null && !definesWorkflow(chunk));
  const reach = (chunk: Chunk, seen = new Set<Chunk>()): Chunk[] => {
    if (seen.has(chunk)) return [];
    seen.add(chunk);
    const body = chunk.id === null ? chunk.text : chunk.text.replace(new RegExp(`^[^=(]*\\b${chunk.id}\\b`), "");
    return [
      chunk,
      ...helpers
        .filter((helper) => helper !== chunk && helper.id !== null && reference(helper.id).test(body))
        .flatMap((helper) => reach(helper, seen)),
    ];
  };

  const reported = new Set<string>();
  for (const chunk of chunks.filter(definesWorkflow)) {
    const calls = reach(chunk).flatMap((c) => c.calls);
    for (let i = 0; i < calls.length; i++) {
      for (let j = i + 1; j < calls.length; j++) {
        const [a, b] = [calls[i], calls[j]];
        if (a.line === b.line && a.name === b.name) continue;
        if (!collide(a.name, b.name)) continue;
        const key = [a.line, b.line].sort().join(":");
        if (reported.has(key)) continue;
        reported.add(key);
        problems.push(
          `line ${a.line} ${a.primitive}("${a.name}") and line ${b.line} ${b.primitive}("${b.name}") can claim the same step name in one run; T3 pauses the run when the second one is reached`,
        );
      }
    }
  }
  return problems;
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  const targets =
    files.length > 0
      ? files
      : readdirSync(join(factoryDir, "workflows"))
          .filter((f) => f.endsWith(".ts"))
          .map((f) => join(factoryDir, "workflows", f));
  let failed = false;
  for (const file of targets) {
    for (const problem of checkWorkflowSource(readFileSync(file, "utf8"))) {
      failed = true;
      console.error(`${file}: ${problem}`);
    }
  }
  if (failed) process.exit(1);
  console.log(`workflow files ok (${targets.length})`);
}
