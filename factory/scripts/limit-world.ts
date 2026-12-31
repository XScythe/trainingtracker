// A synthetic T3 for tests of the factory's sweeps: a `t3` on PATH that lists and shows threads and workflow runs and
// keeps the workflow store, and a state database holding each message's stored time and each run's provider (the columns
// usage-limit.ts and silent-stall.ts read).
// The real usage-limit.ts, live-implementers.ts and resume-limited.ts run against it, each as its own process, at
// whatever clock the test gives it. A `gh` on PATH answers a pull request's state. No thread has a worktree, so a census here never signals a process.
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "usage-limit.ts");
const CENSUS = join(import.meta.dir, "live-implementers.ts");
const RESUME = join(import.meta.dir, "resume-limited.ts");
const END_CLOSED = join(import.meta.dir, "end-closed-reviews.ts");
export const NOTICE = "You've hit your 5-hour limit · resets 1:50pm (Europe/Berlin)";
const RATE_LIMIT = "Claude API rate limit reached. Try again later.";

type Message = {
  role: "system" | "user" | "assistant";
  text: string;
  at?: number;
  run?: number;
  /** The CLI wrote it, not the model: a quota or API notice. Defaults to true for the usage limit's wording. */
  byProvider?: boolean;
};
export type FakeThread = {
  /** One letter; the thread id is made of it. */
  id: string;
  status?: string;
  provider?: string;
  model?: string;
  /** When its latest turn ended, as T3's run row holds it; defaults to `at`. */
  endedAt?: number | null;
  createdBy?: string;
  title?: string;
  /** T3's reason for the failure. */
  error?: string | null;
  messages?: Message[];
  /** Shorthand for one assistant message written at `at`. */
  text?: string;
  /** When the notice was written. */
  at: number;
  /** The thread's last update, which T3 moves on after the notice; defaults to `at`. */
  updatedAt?: number;
  /** When T3 created the thread; defaults to `at`. */
  createdAt?: number;
  /** The listing still says live, but `thread show` reports the turn ended: a census confirms such an orphan stopped. */
  stops?: boolean;
};
export type FakeRun = {
  runId: string;
  workflow: string;
  status: string;
  /** What `workflow show` prints; "fail" makes it fail. Defaults to a run that names no thread. */
  show?: string;
  /** Why the run stands where it does, as `workflow list` prints it. */
  detail?: string;
  /** How many times the run has paused. */
  pauses?: number;
  subject?: { url: string };
};
/** The `t3` commands a test can break. */
export type T3Command =
  | "thread list"
  | "thread show"
  | "workflow list"
  | "workflow show"
  | "workflow store list"
  | "workflow store set"
  | "workflow resume"
  | "workflow cancel";

export const threadId = (id: string) => `workflow:${id.repeat(64)}`;
const runId = (id: string, ordinal: number) => `run:${id}:${ordinal}`;

export function limitWorld() {
  const dir = mkdtempSync(join(tmpdir(), "limit-world-"));
  mkdirSync(join(dir, "userdata"));
  writeFileSync(join(dir, "clock.js"), "const now = Number(process.env.FAKE_NOW);\nif (now) Date.now = () => now;\n");
  writeFileSync(
    join(dir, "t3"),
    `#!/bin/sh
d='${dir}'
for broken in "$1 $2" "$1 $2 $3"; do
  if [ -e "$d/broken-$broken" ]; then echo "t3 $broken: broken" >&2; exit 1; fi
done
case "$1 $2 $3" in
  "thread list "*) cat "$d/list.json" ;;
  "thread show "*) cat "$d/show-$3.json" ;;
  "workflow list "*) cat "$d/runs.json" ;;
  "workflow show "*) cat "$d/run-$3.json" ;;
  "workflow resume "*) echo "$3" >> "$d/resumed" ;;
  "workflow cancel "*) echo "$3" >> "$d/cancelled" ;;
  "workflow store list") cat "$d/store.json" ;;
  "workflow store set") echo "$5" >> "$d/sets"; printf '[{"key":"%s","value":%s}]' "$4" "$5" > "$d/store.json" ;;
  *) echo "unexpected t3 $*" >&2; exit 2 ;;
esac
`,
    { mode: 0o755 },
  );
  // `gh pr view <url> --json state,number --jq …` prints "<state> <number>", open unless the test says otherwise, and
  // `--json state,closedAt` "<state> <when>", or null while it is open. As the
  // real `gh` does, it reads the number from any `http(s)://<host>/<owner>/<repo>/pull/<n>` URL with any suffix, and
  // takes anything else for a branch name no pull request has.
  writeFileSync(
    join(dir, "gh"),
    `#!/bin/sh
d='${dir}'
if [ -e "$d/broken-gh $1 $2" ]; then echo "gh $1 $2: broken" >&2; exit 1; fi
n=$(printf '%s' "$3" | sed -nE 's#^https?://[^/?#]+/[^/?#]+/[^/?#]+/pull/0*([0-9]+)([^0-9].*)?$#\\1#p')
if [ -z "$n" ]; then echo "no pull requests found for branch $3" >&2; exit 1; fi
state=$(cat "$d/pr-$n" 2>/dev/null || echo OPEN)
if [ "$5" = state,closedAt ]; then echo "$state $(cat "$d/closed-$n" 2>/dev/null || echo null)"; else echo "$state $n"; fi
`,
    { mode: 0o755 },
  );
  writeFileSync(join(dir, "resumed"), "");
  writeFileSync(join(dir, "cancelled"), "");
  writeFileSync(join(dir, "list.json"), "[]");
  writeFileSync(join(dir, "runs.json"), "[]");
  writeFileSync(join(dir, "store.json"), "[]");
  writeFileSync(join(dir, "sets"), "");
  const database = join(dir, "userdata", "statev2.sqlite");
  const db = new Database(database);
  // Nothing here has to survive a power cut: waiting for the disk took 20 ms a write, and minutes a test file.
  db.exec("pragma synchronous = off");
  db.exec(
    "create table orchestration_v2_projection_messages (message_id text primary key, thread_id text, run_id text, role text, created_at text, payload_json text)",
  );
  db.exec("create table orchestration_v2_projection_runs (run_id text primary key, thread_id text, provider text, completed_at text)");
  const rows: Record<string, unknown>[] = [];
  let messages = 0;
  const env = (now: number) => ({
    ...process.env,
    HOME: dir,
    PATH: `${dir}:${process.env.PATH}`,
    T3CODE_HOME: dir,
    FAKE_NOW: String(now),
  });
  const run = (now: number, script: string, args: string[]) => {
    const result = Bun.spawnSync([process.execPath, "--preload", join(dir, "clock.js"), script, ...args], {
      env: env(now),
      stdout: "pipe",
      stderr: "pipe",
    });
    const out = result.stdout.toString().trim();
    const err = result.stderr.toString();
    if (result.exitCode !== 0) throw new Error(`${script} exited ${result.exitCode}: ${err}`);
    return { out, err };
  };

  return {
    /** Adds a thread, or replaces what T3 says about one already added. */
    thread(thread: FakeThread): string {
      const id = threadId(thread.id);
      const said: Message[] = thread.messages ?? [{ role: "assistant", text: thread.text ?? NOTICE }];
      const latest = Math.max(1, ...said.map((m) => m.run ?? 1));
      const row = {
        threadId: id,
        title: thread.title ?? "tt-implement: implement",
        status: thread.status ?? "failed",
        createdBy: thread.createdBy ?? "system",
        providerInstanceId: thread.provider ?? "claudeAgent",
        model: thread.model ?? "claude-opus-5-6",
        latestRunId: runId(thread.id, latest),
        updatedAt: new Date(thread.updatedAt ?? thread.at).toISOString(),
        createdAt: new Date(thread.createdAt ?? thread.at).toISOString(),
      };
      db.query("delete from orchestration_v2_projection_messages where thread_id = ?").run(id);
      db.query("delete from orchestration_v2_projection_runs where thread_id = ?").run(id);
      for (let ordinal = 1; ordinal <= latest; ordinal++) {
        db.query("insert into orchestration_v2_projection_runs values (?, ?, ?, ?)").run(
          runId(thread.id, ordinal),
          id,
          row.providerInstanceId,
          thread.endedAt === null ? null : new Date(thread.endedAt ?? thread.at).toISOString(),
        );
      }
      for (const message of said) {
        // As T3 does: a message the API answered keeps the API's `msg_` id, one the CLI made up has a UUID.
        const serial = String(++messages).padStart(12, "0");
        const byProvider = message.byProvider ?? message.text.startsWith("You've hit your ");
        const nativeId = byProvider ? `00000000-0000-4000-8000-${serial}` : `msg_${serial}%3Atext%3A0`;
        db.query("insert into orchestration_v2_projection_messages values (?, ?, ?, ?, ?, ?)").run(
          `message:provider:${row.providerInstanceId}:native-item:${nativeId}`,
          id,
          runId(thread.id, message.run ?? 1),
          message.role,
          new Date(message.at ?? thread.at).toISOString(),
          JSON.stringify({ text: message.text }),
        );
      }
      const at = rows.findIndex((r) => r.threadId === id);
      if (at >= 0) rows[at] = row;
      else rows.push(row);
      writeFileSync(join(dir, "list.json"), JSON.stringify(rows));
      writeFileSync(
        join(dir, `show-${id}.json`),
        JSON.stringify({
          thread: thread.stops ? { ...row, status: "interrupted" } : row,
          error: thread.error === undefined ? RATE_LIMIT : thread.error,
          messages: said.map((m) => ({ role: m.role, runId: runId(thread.id, m.run ?? 1), text: m.text })),
        }),
      );
      return id;
    },
    /** `tt/limited-until` as the store holds it. */
    stored(): number | undefined {
      return (JSON.parse(readFileSync(join(dir, "store.json"), "utf8")) as { value: number }[])[0]?.value;
    },
    store(value: number): void {
      writeFileSync(join(dir, "store.json"), JSON.stringify([{ key: "tt/limited-until", value }]));
    },
    /** Every value ever written to the store, in order. */
    sets(): number[] {
      return readFileSync(join(dir, "sets"), "utf8").split("\n").filter(Boolean).map(Number);
    },
    /** The workflow runs T3 lists. */
    runs(list: FakeRun[]): void {
      writeFileSync(join(dir, "runs.json"), JSON.stringify(list.map(({ show: _show, ...row }) => row)));
      for (const entry of list) {
        rmSync(join(dir, `broken-workflow show ${entry.runId}`), { force: true });
        if (entry.show === "fail") writeFileSync(join(dir, `broken-workflow show ${entry.runId}`), "");
        else writeFileSync(join(dir, `run-${entry.runId}.json`), entry.show ?? "{}");
      }
    },
    /** Makes a `t3` command fail until it is mended. `what` may name one thread or run: "thread show <id>". */
    breaks(what: T3Command | `${T3Command} ${string}` | "gh pr view"): void {
      writeFileSync(join(dir, `broken-${what}`), "");
    },
    mends(what: T3Command | `${T3Command} ${string}` | "gh pr view"): void {
      rmSync(join(dir, `broken-${what}`), { force: true });
    },
    /** Takes T3's database away, as a version that moved or renamed it would. */
    loseDatabase(): void {
      renameSync(database, `${database}.gone`);
    },
    findDatabase(): void {
      renameSync(`${database}.gone`, database);
    },
    /** What `gh pr view` says about pull request `number`. */
    pullRequest(number: number, state: "OPEN" | "MERGED" | "CLOSED", closedAt?: number): void {
      writeFileSync(join(dir, `pr-${number}`), `${state}\n`);
      if (closedAt !== undefined) writeFileSync(join(dir, `closed-${number}`), new Date(closedAt).toISOString());
    },
    /** Every run `t3 workflow resume` was asked for, in order. */
    resumed(): string[] {
      return readFileSync(join(dir, "resumed"), "utf8").split("\n").filter(Boolean);
    },
    /** Every run `t3 workflow cancel` was asked for, in order. */
    cancelled(): string[] {
      return readFileSync(join(dir, "cancelled"), "utf8").split("\n").filter(Boolean);
    },
    /** Runs end-closed-reviews.ts while the clock reads `now`. */
    endClosed(now: number): { out: string; err: string } {
      return run(now, END_CLOSED, []);
    },
    /** Runs resume-limited.ts while the clock reads `now`. */
    resume(now: number): { out: string; err: string } {
      return run(now, RESUME, []);
    },
    /** Runs live-implementers.ts while the clock reads `now`. */
    census(now: number): { out: string; err: string } {
      return run(now, CENSUS, []);
    },
    /** Runs usage-limit.ts with `args` while the clock reads `now`. */
    record(now: number, ...args: string[]): { until: number | null; settled?: boolean; out: string; err: string } {
      const { out, err } = run(now, SCRIPT, args);
      return { ...(JSON.parse(out) as { until: number | null; settled?: boolean }), out, err };
    },
    dispose(): void {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
export type LimitWorld = ReturnType<typeof limitWorld>;
