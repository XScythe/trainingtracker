// Opens or updates the one issue that lists the domain layer's surviving mutants (.github/workflows/mutation.yml).
// Usage: bun scripts/ci/mutation-issue.ts <mutation.json>   (Stryker's JSON report; GH_TOKEN, GH_REPO and the GITHUB_* run variables)
// It gates nothing: a human reads the issue and decides which survivors deserve a test.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const TITLE = "Mutation testing: surviving mutants";
const LABEL = "needs-triage";
/** Who `github.token` writes as. The repository is public: only this author's issue is ever overwritten. */
const BOT = "github-actions[bot]";

type Position = { line: number; column: number };
type Mutant = {
  /** Unique within one report. */
  id: string;
  status: "Killed" | "Survived" | "NoCoverage" | "Timeout" | "CompileError" | "RuntimeError" | "Ignored" | "Pending";
  mutatorName: string;
  replacement?: string;
  location: { start: Position; end: Position };
};
/** The parts of Stryker's JSON report (mutation-testing-report-schema) the issue reads. */
export type MutationReport = { files: Record<string, { source: string; mutants: Mutant[] }> };
type Run = { url: string; commit: string; date: string };
export type Gh = (args: string[], input?: string) => string;

const DETECTED: ReadonlySet<Mutant["status"]> = new Set(["Killed", "Timeout"]);
const SURVIVING: ReadonlySet<Mutant["status"]> = new Set(["Survived", "NoCoverage"]);

/** Stryker's mutation score: detected out of detected and surviving; compile errors, ignored and the rest do not count. */
const score = (mutants: readonly Mutant[]) => {
  const detected = mutants.filter((m) => DETECTED.has(m.status)).length;
  const valid = detected + mutants.filter((m) => SURVIVING.has(m.status)).length;
  return { detected, valid, percent: valid === 0 ? "n/a" : `${((100 * detected) / valid).toFixed(2)}%` };
};

/** The source text a mutant replaces. Report positions are 1-based; the end column is excluded. */
const original = (lines: readonly string[], { start, end }: Mutant["location"]) => {
  const picked = lines.slice(start.line - 1, end.line);
  const last = picked.length - 1;
  picked[last] = (picked[last] ?? "").slice(0, end.column - 1);
  picked[0] = (picked[0] ?? "").slice(start.column - 1);
  return picked.join("\n");
};

const SNIPPET_LENGTH = 80;
/** GitHub's limit for an issue body. */
const BODY_LIMIT = 65_536;

/** A Markdown code span on one line, fenced by more backticks than the code itself holds. */
const code = (text: string) => {
  const flat = text.replace(/\s+/g, " ").trim();
  const short = flat.length > SNIPPET_LENGTH ? `${flat.slice(0, SNIPPET_LENGTH - 1)}…` : flat;
  const fence = "`".repeat(Math.max(0, ...(short.match(/`+/g) ?? []).map((run) => run.length)) + 1);
  const pad = short.startsWith("`") || short.endsWith("`") ? " " : "";
  return `${fence}${pad}${short}${pad}${fence}`;
};

/** Snippets can read the same twice, so each row names its column and its id in the report. */
const mutantLine = (lines: readonly string[], m: Mutant) => {
  const { line, column } = m.location.start;
  const note = m.status === "NoCoverage" ? ", no test runs it" : "";
  return `- line ${line}, column ${column}: ${code(original(lines, m.location))} → ${code(m.replacement ?? "")} (${m.mutatorName}, mutant ${m.id}${note})`;
};

const section = (head: string, listed: readonly string[], left: number) =>
  [head, ...listed, ...(left > 0 ? [`- ${left} more in the report artifact`] : []), "\n</details>"].join("\n");

/**
 * One collapsed section per file with survivors, together at most `room` characters. Files share the room evenly, the
 * shortest first, so what a short list does not use goes to the longer ones.
 */
const fileSections = (report: MutationReport, room: number) => {
  const files = Object.entries(report.files)
    .flatMap(([path, file]) => {
      const survivors = file.mutants.filter((m) => SURVIVING.has(m.status)).sort((a, b) => a.location.start.line - b.location.start.line);
      if (survivors.length === 0) return [];
      const source = file.source.split("\n");
      const head = `<details>\n<summary>${path}: ${survivors.length} surviving, score ${score(file.mutants).percent}</summary>\n`;
      return [{ path, head, lines: survivors.map((m) => mutantLine(source, m)) }];
    })
    .sort((a, b) => a.lines.join("\n").length - b.lines.join("\n").length);
  // What every section takes with nothing listed, and the newline that joins it to the next.
  let free = room - files.reduce((sum, f) => sum + section(f.head, [], f.lines.length).length + 1, 0);
  return files
    .map((file, done) => {
      let share = Math.floor(free / (files.length - done));
      const listed: string[] = [];
      for (const line of file.lines) {
        if (line.length + 1 > share) break;
        listed.push(line);
        share -= line.length + 1;
        free -= line.length + 1;
      }
      return { path: file.path, text: section(file.head, listed, file.lines.length - listed.length) };
    })
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((f) => f.text);
};

const FIRST_SCORE = /^First score: .*$/m;

/** The body for this run. The first score is kept from the body it replaces, so the starting point is never lost. */
const issueBody = (report: MutationReport, run: Run, previous: string) => {
  const total = score(Object.values(report.files).flatMap((f) => f.mutants));
  const stamp = `on ${run.date}, commit ${run.commit.slice(0, 7)}, [run](${run.url})`;
  const header = [
    `Mutation score: **${total.percent}** (${total.detected} of ${total.valid} mutants detected) ${stamp}`,
    FIRST_SCORE.exec(previous.replace(/\r\n/g, "\n"))?.[0] ?? `First score: **${total.percent}** ${stamp}`,
    "",
    "Weekly mutation testing of `src/domain/` (`.github/workflows/mutation.yml`), which rewrites this body on every run; it gates nothing.",
    "A surviving mutant is a change to the code that no test noticed: decide which ones deserve a test.",
    "The full HTML report is the `mutation-report` artifact of the run.",
    "",
  ].join("\n");
  const sections = fileSections(report, BODY_LIMIT - header.length - 1);
  return `${header}\n${sections.length > 0 ? sections.join("\n") : "No surviving mutants."}`;
};

type Listed = { number: number; title: string; body: string | null; pull_request?: unknown };

/** The workflow's own issue, open or closed, from the issue list itself: search results lag behind a new issue. */
const existingIssue = (gh: Gh): Listed | undefined => {
  const query = `state=all&creator=${encodeURIComponent(BOT)}&per_page=100`;
  const pages = JSON.parse(gh(["api", "--paginate", "--slurp", `repos/{owner}/{repo}/issues?${query}`])) as Listed[][];
  return pages
    .flat()
    .filter((i) => i.title === TITLE && !i.pull_request)
    .sort((a, b) => a.number - b.number)[0];
};

/** Opens the issue once; every later run rewrites its body and leaves its labels and open or closed state to the human. */
export function publishIssue(report: MutationReport, run: Run, gh: Gh): void {
  const issue = existingIssue(gh);
  const body = issueBody(report, run, issue?.body ?? "");
  if (issue) gh(["issue", "edit", String(issue.number), "--body-file", "-"], body);
  else gh(["issue", "create", "--title", TITLE, "--label", LABEL, "--body-file", "-"], body);
}

const gh: Gh = (args, input) => {
  const r = spawnSync("gh", args, { encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`gh ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout;
};

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

if (import.meta.main) {
  const reportFile = process.argv[2];
  if (!reportFile) throw new Error("usage: bun scripts/ci/mutation-issue.ts <mutation.json>");
  publishIssue(
    JSON.parse(readFileSync(reportFile, "utf8")) as MutationReport,
    {
      url: `${env("GITHUB_SERVER_URL")}/${env("GITHUB_REPOSITORY")}/actions/runs/${env("GITHUB_RUN_ID")}`,
      commit: env("GITHUB_SHA"),
      date: new Date().toISOString().slice(0, 10),
    },
    gh,
  );
}
