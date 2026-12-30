// Finds the app's crashes, freezes and errors in the device logs of the fuzz walks (.github/workflows/fuzz.yml), and puts
// them in one issue, with the steps that led to each.
// Usage: bun scripts/ci/fuzz-issue.ts <dir>   (the walks' artifacts, a folder each; GH_TOKEN, GH_REPO and the GITHUB_* run variables)
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { type Gh, openOrComment, runGh } from "./open-issue";

const TITLE = "Fuzzing found faults";
const STEPS_SHOWN = 8;
/** Far more than a run has found, and what fits an issue. */
const FAULTS_SHOWN = 20;
const LONGEST_LINE = 300;

/** A fault, however often it came; `before` (the walk's last steps) and `at` are of the first time. */
export type Fault = { what: string; times: number; before: string[]; at: string };
type Run = { id: string; url: string; commit: string };

/** "12-21 14:13:50.123 E/AndroidRuntime( 4242): text", as `adb logcat -v time` prints it. */
const LINE = /^(\S+ \S+) ([VDIWEF])\/(.*?)\s*\(\s*(\d+)\): (.*)$/;

/** What a line says is wrong with the app, or undefined. `next` is what the same tag logged after it. */
function faultOf(level: string, tag: string, text: string, next: string[]): string | undefined {
  if (tag === "AndroidRuntime" && text.startsWith("FATAL EXCEPTION")) {
    // "Process: app.trainingtracker, PID: 4242", then the exception. Other apps crash too.
    return next[0]?.startsWith("Process: app.trainingtracker,") ? `Crash: ${next[1] ?? "no exception logged"}` : undefined;
  }
  // Its process is named by the last 15 characters of the app's id.
  if (text.startsWith("Fatal signal") && text.includes("trainingtracker)")) return `Native crash: ${text}`;
  if (text.startsWith("ANR in app.trainingtracker")) return "The app stopped answering (ANR)";
  // The rest of an object it logged over several lines.
  if (tag === "ReactNativeJS" && text.startsWith(" ")) return undefined;
  // The app itself warns only of something that failed; libraries also warn of what is deprecated.
  if (tag === "ReactNativeJS" && (level === "E" || (level === "W" && !text.includes("deprecated")))) return `JavaScript: ${text}`;
  if (tag === "FuzzWalk" && text.endsWith("PROCESS GONE")) return "The app's process ended, and no crash was logged";
  return undefined;
}

/** The faults in these logs, by file name, each kind once. Numbers do not make two faults differ. */
export function faultsIn(logs: Record<string, string>): Fault[] {
  const faults = new Map<string, Fault>();
  for (const [at, log] of Object.entries(logs)) {
    const lines = log.split(/\r?\n/).flatMap((line) => {
      const [, , level = "", tag = "", pid = "", text = ""] = LINE.exec(line) ?? [];
      return tag ? [{ level, tag, pid, text: text.slice(0, LONGEST_LINE) }] : [];
    });
    const steps: string[] = [];
    // A crash also ends the process, which the walk then notices.
    let crashed = false;
    for (const [i, { level, tag, pid, text }] of lines.entries()) {
      const isTagsNext = (line: (typeof lines)[number]) => line.tag === tag && line.pid === pid;
      const next =
        tag === "AndroidRuntime"
          ? lines
              .slice(i + 1, i + 50)
              .filter(isTagsNext)
              .map((line) => line.text)
          : [];
      const what = faultOf(level, tag, text, next);
      const gone = tag === "FuzzWalk" && text.endsWith("PROCESS GONE");
      if (what && !(gone && crashed)) {
        const key = what.replace(/0x[\da-f]+|\d+/gi, "#");
        const known = faults.get(key);
        if (known) known.times++;
        else faults.set(key, { what, times: 1, before: steps.slice(-STEPS_SHOWN), at });
      }
      if (what && /^(Native c|C)rash/.test(what)) crashed = true;
      if (gone) crashed = false;
      else if (tag === "FuzzWalk") steps.push(text);
    }
  }
  // An error nothing caught is logged by JavaScript, "[RangeError: no such log]" or with more on the lines after it, and again by the crash it causes.
  const all = [...faults.values()];
  const crashes = all.filter(({ what }) => what.startsWith("Crash: "));
  return all.filter(({ what }) => {
    const error = /^JavaScript: (?:\{ )?\[(.+)\]$/.exec(what)?.[1];
    return error === undefined || !crashes.some((crash) => crash.what.includes(error));
  });
}

/** In a code block, where a name or a number links to nobody. */
const block = (lines: string[]) => ["```text", ...lines.map((line) => line.replaceAll("```", "'''")), "```"].join("\n");

export function reportFaults(faults: Fault[], run: Run, gh: Gh): void {
  if (faults.length === 0) return;
  const body = [
    `A walk through the app at random ran into ${faults.length === 1 ? "a fault" : `${faults.length} faults`} ([run](${run.url}), commit ${run.commit.slice(0, 7)}).`,
    ...faults
      .slice(0, FAULTS_SHOWN)
      .map(({ what, times, before, at }) =>
        [
          `### ${times === 1 ? "Once" : `${times} times`}, first in \`${at}\``,
          block([what]),
          before.length > 0 ? `The steps before it:\n\n${block(before)}` : "It came before the first step.",
        ].join("\n\n"),
      ),
    ...(faults.length > FAULTS_SHOWN ? [`${faults.length - FAULTS_SHOWN} more are in the logs.`] : []),
    `Screenshots, named by walk and step, and the whole logs: \`gh run download ${run.id} -p "fuzz-*"\` (kept 14 days). Close this issue once they are dealt with: the next faults open a new one.`,
  ].join("\n\n");
  openOrComment(TITLE, body, gh);
}

if (import.meta.main) {
  const dir = process.argv[2];
  if (!dir) throw new Error("usage: bun scripts/ci/fuzz-issue.ts <dir>");
  const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((file) => /^logcat-\d+\.txt$/.test(path.basename(file)));
  // Without this a run whose artifacts moved would look like one that found nothing.
  if (files.length === 0) throw new Error(`no device log in ${dir}`);
  const faults = faultsIn(Object.fromEntries(files.toSorted().map((file) => [file, readFileSync(path.join(dir, file), "utf8")])));
  const { GITHUB_RUN_ID = "", GITHUB_SHA = "", GITHUB_SERVER_URL = "", GITHUB_REPOSITORY = "", GITHUB_STEP_SUMMARY } = process.env;
  const url = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;
  const summary = [`${faults.length} faults in ${files.length} logs`, ...faults.map(({ what, times }) => `- ${times}x ${what}`)].join("\n");
  console.log(summary);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${summary}\n`);
  reportFaults(faults, { id: GITHUB_RUN_ID, url, commit: GITHUB_SHA }, runGh);
}
