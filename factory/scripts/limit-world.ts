// A synthetic T3 for tests of the usage-limit recorder: a `t3` on PATH that lists and shows threads and keeps the
// workflow store, and a state database holding each message's stored time (the columns usage-limit.ts reads). The real
// usage-limit.ts runs against it as its own process, at whatever clock the test gives it.
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "usage-limit.ts");
export const NOTICE = "You've hit your 5-hour limit · resets 1:50pm (Europe/Berlin)";
const RATE_LIMIT = "Claude API rate limit reached. Try again later.";

type Message = { role: "system" | "user" | "assistant"; text: string; at?: number; run?: number };
export type FakeThread = {
  /** One letter; the thread id is made of it. */
  id: string;
  status?: string;
  provider?: string;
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
};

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
case "$1 $2 $3" in
  "thread list "*) cat "$d/list.json" ;;
  "thread show "*) cat "$d/show-$3.json" ;;
  "workflow store list") cat "$d/store.json" ;;
  "workflow store set") echo "$5" >> "$d/sets"; printf '[{"key":"%s","value":%s}]' "$4" "$5" > "$d/store.json" ;;
  *) echo "unexpected t3 $*" >&2; exit 2 ;;
esac
`,
    { mode: 0o755 },
  );
  writeFileSync(join(dir, "list.json"), "[]");
  writeFileSync(join(dir, "store.json"), "[]");
  writeFileSync(join(dir, "sets"), "");
  const database = join(dir, "userdata", "statev2.sqlite");
  const db = new Database(database);
  db.exec(
    "create table orchestration_v2_projection_messages (message_id text primary key, thread_id text, run_id text, role text, created_at text, payload_json text)",
  );
  const rows: Record<string, unknown>[] = [];
  let messages = 0;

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
        latestRunId: runId(thread.id, latest),
        updatedAt: new Date(thread.updatedAt ?? thread.at).toISOString(),
      };
      db.query("delete from orchestration_v2_projection_messages where thread_id = ?").run(id);
      for (const message of said) {
        db.query("insert into orchestration_v2_projection_messages values (?, ?, ?, ?, ?, ?)").run(
          `m${String(++messages).padStart(6, "0")}`,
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
          thread: row,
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
    /** Takes T3's database away, as a version that moved or renamed it would. */
    loseDatabase(): void {
      rmSync(database);
    },
    /** Runs usage-limit.ts with `args` while the clock reads `now`. */
    record(now: number, ...args: string[]): { until: number | null; out: string; err: string } {
      const result = Bun.spawnSync([process.execPath, "--preload", join(dir, "clock.js"), SCRIPT, ...args], {
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, T3CODE_HOME: dir, FAKE_NOW: String(now) },
        stdout: "pipe",
        stderr: "pipe",
      });
      const out = result.stdout.toString().trim();
      const err = result.stderr.toString();
      if (result.exitCode !== 0) throw new Error(`usage-limit.ts exited ${result.exitCode}: ${err}`);
      return { until: (JSON.parse(out) as { until: number | null }).until, out, err };
    },
    dispose(): void {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
export type LimitWorld = ReturnType<typeof limitWorld>;
