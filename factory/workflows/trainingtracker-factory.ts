// TrainingTracker software factory: the Foreman, as T3 Code workflows.
// Lives in the repo; symlinked into ~/.t3/workflows/ (see factory/README.md).
// Agent briefs and models come from factory/agents/<name>/agent.md, settings from factory/factory.json,
// both read inside steps so every run journals the exact brief it used.
// Bump a workflow's `version` whenever its body changes (T3 replays journals by step name).
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const {
  workflow,
  step,
  agent,
  within,
  ask,
  wait,
  sleep,
  stop,
  skip,
  title,
  subject,
  tags,
  start,
  runs,
  store,
  every,
  daily,
  issues,
  pullRequests,
  Issue,
  PullRequest,
  Tick,
} = T3;

// `TT_PROJECT` points the scripted-runtime tests at a checkout; a deploy never sets it.
const PROJECT = process.env.TT_PROJECT ?? "/home/alexk/.t3/projects/trainingtracker";
const FACTORY = join(PROJECT, "factory");
const BUN = process.env.BUN_BIN ?? "/home/alexk/.bun/bin/bun";
const ENDED = ["completed", "stopped", "skipped", "cancelled"];
const MINUTE = 60_000;

// ---------- helpers (pure or Effect-returning; call only inside step) ----------

const run = (command: string, args: string[]) =>
  Effect.tryPromise({
    try: () =>
      new Promise<string>((resolve, reject) =>
        execFile(command, args, { cwd: PROJECT, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) =>
          error ? reject(new Error(`${command} ${args.join(" ")}: ${stderr || error.message}`)) : resolve(stdout.trim()),
        ),
      ),
    catch: (error) => (error instanceof Error ? error : new Error(String(error))),
  });

const script = (name: string, args: string[] = []) => run(BUN, [join(FACTORY, "scripts", name), ...args]);

const readText = (path: string) => Effect.try({ try: () => readFileSync(path, "utf8"), catch: (error) => new Error(String(error)) });

const AgentSpec = Schema.Struct({
  brief: Schema.String,
  instance: Schema.String,
  model: Schema.String,
  runtimeMode: Schema.String,
  workspace: Schema.String,
  timeout: Schema.String,
  // Idle grace for agents that end turns while a subagent works (frontmatter `quiet:`); absent in older journals.
  quiet: Schema.optional(Schema.String),
});
type AgentSpec = typeof AgentSpec.Type;

// Variables a brief may leave out: `{{inventory}}` is the class-inventory step, which only a rework with a checkpoint gets.
const OPTIONAL_VARS: Record<string, string> = { inventory: "" };
/**
 * The workflow takes an agent's result when its turn ends, so a command still running then (a check queued behind other
 * checks for the shared lock, say) counts as never run. On 2026-12-14 #144's conflict agent ended its turn with
 * `check:quick` queued and handed in an unfinished merge as `disputed`. Telling the agent to wait is not enough:
 * `t3_background_wait` only registers the task and returns, so the turn still ends. An agent that may wait has `quiet:`
 * in its frontmatter, and the agent step then asks for its result only after the thread has been idle that long (the
 * woken turn submits); every other agent runs its commands in the foreground. The brief's rule follows from that field.
 */
const WAIT_RULE =
  "A command you start can outlast your turn: a full check, or the pre-push check a push runs, can queue behind other checks for an hour, past a foreground command's time limit. Run such a command in the background and call `t3_background_wait` with its task id, then end your turn without submitting: the workflow waits for you to be woken, and you act on the command's result in the turn it wakes. Submit only when every command you started has finished.";
const FOREGROUND_RULE =
  "Run every command in the foreground and wait for it: the workflow reads your result when your turn ends, so a command still running then counts as never run. Never end your turn with a command running.";
/**
 * Step 1 of every brief that pushes to a PR branch (`{{checkout}}`). A fresh attempt starts from the PR head GitHub has,
 * in its own worktree: an earlier agent's worktree can still hold the branch with an uncommitted merge, and checking the branch out by name
 * there either refuses or, worked around, continues that merge.
 */
const CHECKOUT_RULE = [
  "Check out the PR's current head in your own worktree, detached, never the branch by name, and never in another worktree, even one that holds this branch (an earlier agent may have left it mid-merge; it stays as it is). Push with `git push origin HEAD:refs/heads/<branch>`.",
  "",
  "   ```bash",
  "   gh pr view {{prUrl}} --json headRefName --jq .headRefName   # the branch: <branch> below",
  "   git fetch origin <branch> main",
  "   git checkout --detach origin/<branch>",
  "   ```",
].join("\n");
const loadAgent = (name: string, vars: Record<string, string | number>) =>
  readText(join(FACTORY, "agents", name, "agent.md")).pipe(
    Effect.map((text) => {
      const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
      if (!match) throw new Error(`factory/agents/${name}/agent.md has no frontmatter`);
      const meta: Record<string, string> = {};
      for (const line of match[1].split("\n")) {
        const at = line.indexOf(":");
        if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
      }
      // `{{factory}}` is this checkout's factory folder, for scripts an agent runs from another worktree.
      const known: Record<string, string | number> = { ...OPTIONAL_VARS, factory: FACTORY, ...vars };
      known.checkout = CHECKOUT_RULE.replaceAll("{{prUrl}}", String(known.prUrl ?? "{{prUrl}}"));
      const brief = match[2].replace(/\{\{(\w+)\}\}/g, (_, key) => String(known[key] ?? `{{${key}}}`));
      return {
        brief: `${brief.trim()}\n\n${meta.quiet ? WAIT_RULE : FOREGROUND_RULE}\n\nRepository: ${PROJECT} (GitHub XScythe/trainingtracker). Skills live in factory/skills.`,
        instance: meta.instance ?? "opencode",
        model: meta.model ?? "github-copilot/mai-code-2-flash",
        runtimeMode: meta.runtimeMode ?? "full-access",
        workspace: meta.workspace ?? "root",
        timeout: meta.timeout ?? "1 hour",
        ...(meta.quiet ? { quiet: meta.quiet } : {}),
      };
    }),
  );

const agentOptions = (spec: AgentSpec) => ({
  project: PROJECT,
  brief: spec.brief,
  model: { instanceId: spec.instance, model: spec.model },
  runtimeMode: spec.runtimeMode,
  timeout: spec.timeout,
  ...(spec.quiet ? { quiet: spec.quiet } : {}),
  workspace: spec.workspace === "worktree" ? { type: "worktree", baseRef: "origin/main", startFromOrigin: true } : { type: "root" },
});

const readConfig = readText(join(FACTORY, "factory.json"));

// Pause switch: `bun factory/scripts/pause.ts on|off` sets this store key and wakes waiting runs.
const PAUSED = store.entry("tt/paused", Schema.Boolean);
const readPaused = PAUSED.get.pipe(Effect.map((value) => Option.getOrElse(value, () => false)));
// Holds a run at its start while the factory is paused; re-checks hourly in case a wake-up is missed.
const waitWhilePaused = Effect.gen(function* () {
  for (let check = 1; ; check++) {
    const paused = yield* step(`paused-${check}`, { returns: Schema.Boolean }, readPaused);
    if (!paused) return;
    yield* wait(`resume-${check}`, { channel: "tt-resume", timeout: "1 hour", returns: Schema.Null });
  }
});
// When a spent Claude usage limit resets (epoch ms), recorded by usage-limit.ts from the failed agents' threads.
const LIMITED_UNTIL = store.entry("tt/limited-until", Schema.Number);
/** "" while no usage limit is in force, else why the factory waits. Evaluated inside a step, so it journals. */
const readLimited = LIMITED_UNTIL.get.pipe(
  Effect.map((value) => {
    const until = Option.getOrElse(value, () => 0);
    return until > Date.now() ? `Claude usage limit until ${new Date(until).toISOString()}` : "";
  }),
);
// A run that saw reason for another sweep asks tt-reap for one: when it last asked. Askers only write this key and
// tt-reap only remembers the value it answered, so a request made during a sweep, or answered by one that crashed, stays.
const SWEEP_ASKED = store.entry("tt/reap-asked", Schema.Number);
const askForSweep = Effect.gen(function* () {
  yield* SWEEP_ASKED.set(Date.now());
});
const prNumber = (url: string) => Number(/\/pull\/(\d+)/.exec(url)?.[1] ?? NaN);
const labelsOf = (url: string, kind: "issue" | "pr") => run("gh", [kind, "view", url, "--json", "labels", "--jq", "[.labels[].name]"]);

// ---------- Triage task: a new issue gets explored, a human decides its state ----------

const TRIAGE_STATES = ["ready-for-agent", "ready-for-human", "needs-info", "wontfix"] as const;

workflow(
  "tt-triage",
  {
    version: 1,
    payload: Issue,
    triggers: [issues.opened({ project: PROJECT })],
    asks: { triage: "Triage decision" },
    concurrency: 2,
  },
  Effect.fn(function* (issue) {
    yield* title(`Triage: ${issue.title}`);
    yield* subject(issue);
    yield* tags(["factory", "triage"]);

    const labels: string[] = JSON.parse(yield* step("labels", { returns: Schema.String }, labelsOf(issue.url, "issue")));
    if (labels.some((label) => [...TRIAGE_STATES, "spec"].includes(label))) {
      return yield* skip("already has a state label (spec or ticket from to-tickets)");
    }

    const spec = yield* step("load-triage", { returns: AgentSpec }, loadAgent("triage", { issueUrl: issue.url }));
    const found = yield* agent("triage", {
      ...agentOptions(spec),
      issue: { project: PROJECT, url: issue.url },
      returns: Schema.Struct({
        category: Schema.Literals(["bug", "enhancement"]),
        recommendation: Schema.Literals([...TRIAGE_STATES]),
        summary: Schema.String,
      }),
    });

    const decision = yield* ask("decide", {
      kind: "triage",
      title: `${issue.title}: agent recommends ${found.value.recommendation}`,
      choices: [...TRIAGE_STATES],
      data: { ...found.value, issue: issue.url },
      timeout: "14 days",
    });
    if (Option.isNone(decision)) return yield* stop("no triage decision within 14 days");

    const state = decision.value.choice;
    yield* step("apply-state", { returns: Schema.String }, run("gh", ["issue", "edit", issue.url, "--add-label", state]));
    if (state === "wontfix") {
      yield* step("close", { returns: Schema.String }, run("gh", ["issue", "close", issue.url, "--reason", "not planned"]));
    }
    return { state };
  }),
);

// ---------- Implement task: one ready ticket becomes one PR ----------

const Ticket = Schema.Struct({ number: Schema.Number, url: Schema.String, title: Schema.String });

// The agent pushes a branch and hands back the PR text; the workflow opens the PR as a draft itself, so a factory PR
// never starts CI before review.
const Handoff = Schema.Struct({
  branch: Schema.NullOr(Schema.String),
  title: Schema.String,
  body: Schema.String,
  summary: Schema.String,
});

const implementBody = () =>
  Effect.fn(function* (ticket: typeof Ticket.Type) {
    // The implementer slot frees when this run ends, so it asks for a dispatch a minute later (once this run has ended
    // and no longer counts as active). A spent usage limit instead wakes the factory at the reset.
    const dispatchSoon = (why: string) =>
      step(
        "dispatch-soon",
        { returns: Schema.String },
        Effect.gen(function* () {
          const now = Date.now();
          const started = yield* start(
            wake,
            { until: now + MINUTE, reason: `implement #${ticket.number} ${why}`, sweep: false },
            { key: `after-implement/${ticket.number}/${now}` },
          );
          return started.runId;
        }),
      );
    yield* title(`Implement #${ticket.number} ${ticket.title}`);
    yield* subject(ticket.url);
    yield* tags(["factory", "implement"]);

    yield* step("claim", { returns: Schema.String }, run("gh", ["issue", "edit", ticket.url, "--add-assignee", "@me"]));

    const spec = yield* step(
      "load-implementer",
      { returns: AgentSpec },
      loadAgent("implementer", { issueUrl: ticket.url, issueNumber: ticket.number }),
    );
    // v3: the brief is the same on every attempt. An earlier attempt's pushed work in progress is found by the agent
    // itself when it starts (`wip-branch.ts resume`): T3 retries a failed agent step with this journaled brief, after
    // the first attempt may have pushed, so nothing about the branch can be decided before the agent runs.
    const built = yield* agent.try("implement", { ...agentOptions(spec), issue: { project: PROJECT, url: ticket.url }, returns: Handoff });

    if (built.outcome === "failed" || built.value.branch === null) {
      yield* step("release", { returns: Schema.String }, run("gh", ["issue", "edit", ticket.url, "--remove-assignee", "@me"]));
      if (built.outcome === "failed") {
        // A spent usage limit pauses the whole factory once (dispatch skips until it resets); it is not this ticket's
        // failure, so it does not grow the ticket's back-off. Only this attempt's own thread says so: another
        // thread's limit notice never excuses a failure that has another cause.
        const attempt: string | undefined = built.thread?.threadId;
        if (attempt) {
          const limit = JSON.parse(
            yield* step("usage-limit", { returns: Schema.String }, script("usage-limit.ts", ["--record", "--thread", attempt])),
          );
          if (typeof limit.until === "number") {
            yield* step("wake-at-reset", { returns: Schema.String }, wakeAtReset(limit.until));
            return yield* stop(`usage limit until ${new Date(limit.until).toISOString()}`);
          }
        }
        yield* dispatchSoon("failed");
        return yield* stop(`implementer failed: ${built.reason}`);
      }
      // An escalation is the agent's own `ready-for-human` label; `branch: null` without it is unfinished work.
      const labels: string[] = JSON.parse(yield* step("ticket-labels", { returns: Schema.String }, labelsOf(ticket.url, "issue")));
      yield* dispatchSoon("ended without a PR");
      return yield* stop(labels.includes("ready-for-human") ? "escalated to a human" : "implementer failed: unfinished handoff");
    }
    const handoff = built.value;
    // Opens the draft PR, or returns the one already open for the branch (a retried step must not open two).
    const prUrl = yield* step(
      "open-pr",
      { returns: Schema.String },
      Effect.gen(function* () {
        // The handed-off name must be a branch on origin: an agent that pushed under a local name, or not at all,
        // would otherwise fail inside `gh pr create` with a message about the PR, not the branch.
        const pushed = yield* run("git", ["ls-remote", "--heads", "origin", `refs/heads/${handoff.branch!}`]);
        if (pushed === "")
          return yield* Effect.fail(new Error(`branch ${handoff.branch!} is not on origin: push it with wip-branch.ts push`));
        const existing = yield* run("gh", [
          "pr",
          "list",
          "--head",
          handoff.branch!,
          "--state",
          "open",
          "--json",
          "url",
          "--jq",
          ".[0].url // empty",
        ]);
        if (existing !== "") return existing;
        const file = join(tmpdir(), `tt-pr-${ticket.number}-${Date.now()}.md`);
        yield* Effect.try({ try: () => writeFileSync(file, handoff.body), catch: (error) => new Error(String(error)) });
        return yield* run("gh", [
          "pr",
          "create",
          "--draft",
          "--head",
          handoff.branch!,
          "--base",
          "main",
          "--title",
          handoff.title,
          "--body-file",
          file,
        ]);
      }),
    );
    // The PR's own `tt-review` run starts from the pullRequests.opened trigger.
    yield* dispatchSoon("opened a PR");
    return { prUrl };
  });

// A spent usage limit is recorded instead of failing the ticket (read from the failed attempt's own thread) and wakes
// the factory at its reset (tt-wake); `branch: null` is an escalation only when the ticket carries `ready-for-human`.
// The agent continues an earlier attempt's pushed branch itself (`wip-branch.ts`). The run asks for a dispatch when it
// ends. Older versions were removed once none of their runs was open; a new version keeps the previous one registered
// until its runs finish (T3 refuses to drop a version with unfinished runs).
const implement = workflow("tt-implement", { version: 4, payload: Ticket }, implementBody());

// ---------- Dispatch: starts implement runs for ready tickets, throttled ----------

const dispatchBody = () =>
  Effect.fn(function* () {
    if (yield* step("paused", { returns: Schema.Boolean }, readPaused)) return yield* skip("factory paused");
    const limited = yield* step("limited", { returns: Schema.String }, readLimited);
    if (limited !== "") return yield* skip(limited);
    const config = JSON.parse(yield* step("config", { returns: Schema.String }, readConfig));
    if (!config.throttle.dispatchEnabled) return yield* skip("dispatch disabled in factory.json");

    const active = yield* step(
      "active",
      { returns: Schema.Number },
      runs({ workflow: implement }).pipe(Effect.map((list) => list.filter((r) => !ENDED.includes(r.status)).length)),
    );
    // Implementer threads outlive their runs when T3 resumes a turn the usage limit cut short. Stop those orphans, then
    // count the runs plus the live implementer threads no implement run stands for (a thread a run owns is that run's
    // slot, counted once). Without a census nothing starts: a failed listing is not "zero live".
    const census = JSON.parse(yield* step("live", { returns: Schema.String }, script("live-implementers.ts")));
    // What this census could not settle is handed to tt-reap's next sweep.
    if (census.settled !== true) yield* step("ask-sweep", { returns: Schema.Void }, askForSweep);
    if (typeof census.unrepresented !== "number") return yield* skip(`live implementer census unavailable: ${census.error ?? "no count"}`);
    const unrepresented: number = census.unrepresented;
    const inFlight = active + unrepresented;
    const free = config.throttle.maxParallelImplementations - inFlight;
    if (free <= 0) return yield* skip(`${inFlight} implementation(s) in flight`);

    const ready: { number: number; url: string; title: string }[] = JSON.parse(
      yield* step("ready", { returns: Schema.String }, script("ready-tickets.ts")),
    );
    if (ready.length === 0) return yield* skip("no ready tickets");

    const picked = ready.slice(0, free);
    for (const ticket of picked) {
      yield* step(
        `start-${ticket.number}`,
        { returns: Schema.String },
        Effect.gen(function* () {
          const previous = yield* runs({ workflow: implement, keyPrefix: `issue/${ticket.number}/` });
          const started = yield* start(implement, ticket, {
            key: `issue/${ticket.number}/${previous.length + 1}`,
            subject: ticket.url,
          });
          return started.runId;
        }),
      );
    }
    return { started: picked.map((ticket) => ticket.number) };
  });

// `concurrency: 1`, so the hourly tick and an event-started run never pick tickets at the same time. Skips while the
// factory is paused or a Claude usage limit is in force (`tt/limited-until`, recorded by usage-limit.ts). Started by
// events (a merge, an implement run ending, a usage-limit reset, `pause.ts off`); its hourly tick only backs them up,
// for a ticket a human labels `ready-for-agent` (GitHub cannot notify this host). A census that settled less than
// everything asks tt-reap for a sweep.
const dispatch = workflow("tt-dispatch", { version: 6, payload: Tick, triggers: [every("1 hour")], concurrency: 1 }, dispatchBody());

// ---------- Reap: orphaned agent threads and spent usage limits, between dispatch ticks ----------

// A T3 restart or a usage-limit reset resumes every interrupted thread at once; waiting for the next dispatch tick
// left duplicates running for up to 10 minutes and drove the host to load 77 on 2026-12-06. Runs while paused too.
// A sweep (about 17 CPU-seconds) runs only when it has a reason: the T3 server restarted (on that tick and the next, as
// T3 may resume threads a little after it starts), 30 minutes passed since the last sweep, another run asked for one
// (SWEEP_ASKED), or the last one was not settled: its census or its usage-limit scan did not say `settled: true`, so it
// runs again at every tick until both do. Any other tick costs a clock read and ends as skipped, so it stays off the
// workflows page; so does a sweep that stopped nothing.
// The usage-limit scan reads back to the last settled one (`scannedAt`), so no failure falls between two sweeps.
// The server's start is this process's: T3 updates replace `t3 serve` without systemd seeing a restart.
type ReapState = { serverStart: number; sweptAt: number; pending: number; scannedAt: number; answered: number };
const REAP_STATE = store.entry(
  "tt/reap",
  Schema.Struct({
    serverStart: Schema.Number,
    sweptAt: Schema.Number,
    pending: Schema.Number,
    scannedAt: Schema.Number,
    answered: Schema.Number,
  }),
);
const REAP_BACKSTOP = 30 * MINUTE;
/** A start this far from the recorded one is a new server; clock and uptime jitter stay well under it. */
const RESTART_TOLERANCE = 10_000;
const reapBody = (endsClosed: boolean) =>
  Effect.fn(function* () {
    const clock = JSON.parse(
      yield* step(
        "clock",
        { returns: Schema.String },
        Effect.try({
          try: () => JSON.stringify({ now: Date.now(), serverStart: Math.round(Date.now() - process.uptime() * 1000) }),
          catch: (error) => new Error(String(error)),
        }),
      ),
    ) as { now: number; serverStart: number };
    const prior = yield* step(
      "state",
      { returns: Schema.String },
      Effect.gen(function* () {
        const state = Option.getOrElse(yield* REAP_STATE.get, () => null);
        const asked = Option.getOrElse(yield* SWEEP_ASKED.get, () => 0);
        return JSON.stringify({ state, asked });
      }),
    );
    const { state, asked } = JSON.parse(prior) as { state: ReapState | null; asked: number };
    const restarted = state === null || Math.abs(clock.serverStart - state.serverStart) > RESTART_TOLERANCE;
    const pending = restarted ? 2 : state.pending;
    const due = state === null || clock.now - state.sweptAt >= REAP_BACKSTOP;
    const called = asked !== (state?.answered ?? 0);
    if (pending <= 0 && !due && !called) return yield* skip("nothing to reap");
    const why = restarted ? "T3 restarted" : pending > 0 ? "follow-up" : called ? "asked" : "backstop";

    const census = JSON.parse(yield* step("reap", { returns: Schema.String }, script("live-implementers.ts")));
    const since = state?.scannedAt ?? clock.now - REAP_BACKSTOP;
    const limit = JSON.parse(
      yield* step("usage-limit", { returns: Schema.String }, script("usage-limit.ts", ["--record", "--since", String(since)])),
    );
    const found = typeof limit.until === "number" && limit.until > clock.now;
    if (found) yield* step("wake-at-reset", { returns: Schema.String }, wakeAtReset(limit.until));
    // Paused or not, like the census. Before the resumes, which then have fewer paused runs to ask about.
    const ended: string[] = endsClosed
      ? JSON.parse(yield* step("end-closed", { returns: Schema.String }, script("end-closed-reviews.ts"))).ended
      : [];
    // Resume the runs a limit paused (and, from resume-limited.ts's own rules, those a silent stall paused). Not while the factory is paused or a limit is still in force (a weekly one
    // outlasts a 5-hour one): the resumed agent would only spend its two attempts again. In force is what this sweep's
    // scan found, saved or not, as much as what the store holds.
    let resumed: string[] = [];
    if (
      !found &&
      !(yield* step("paused", { returns: Schema.Boolean }, readPaused)) &&
      (yield* step("limited", { returns: Schema.String }, readLimited)) === ""
    ) {
      resumed = JSON.parse(yield* step("resume-limited", { returns: Schema.String }, script("resume-limited.ts"))).resumed;
    }
    const unfinished = [census.settled === true ? "" : "census", limit.settled === true ? "" : "usage-limit scan"].filter(Boolean);
    // Saved last: a run that fails before this leaves the sweep, its interval and the request as they were.
    yield* step(
      "save-state",
      { returns: Schema.Void },
      REAP_STATE.set({
        serverStart: clock.serverStart,
        sweptAt: clock.now,
        pending: unfinished.length > 0 ? Math.max(1, pending) : Math.max(0, pending - 1),
        scannedAt: limit.settled === true ? clock.now : since,
        answered: asked,
      }),
    );
    const reaped = (census.reaped ?? []).length;
    const left = unfinished.length > 0 ? `${unfinished.join(" and ")} not finished, again next tick` : "";
    if (reaped === 0 && resumed.length === 0 && ended.length === 0) return yield* skip(`swept (${why}): ${left || "nothing to stop"}`);
    return {
      why,
      reaped,
      limitedUntil: limit.until ?? null,
      ...(left ? { left } : {}),
      ...(resumed.length > 0 ? { resumed } : {}),
      ...(ended.length > 0 ? { ended } : {}),
    };
  });
// v3 only finishes what it started.
workflow("tt-reap", { version: 3, payload: Tick, concurrency: 1 }, reapBody(false));
workflow("tt-reap", { version: 4, payload: Tick, triggers: [every("2 minutes")], concurrency: 1 }, reapBody(true));

// ---------- Wake: one dispatch at a known time (a usage-limit reset, or just after an implement run ends) ----------

const Wake = Schema.Struct({ until: Schema.Number, reason: Schema.String, sweep: Schema.Boolean });
/** Starts the wake for a usage-limit reset: one per reset, whoever records it first (the key is the reset). */
const wakeAtReset = (until: number) =>
  Effect.gen(function* () {
    const started = yield* start(
      wake,
      { until: until + MINUTE, reason: "usage limit reset", sweep: true },
      { key: `limit-reset/${until}` },
    );
    return started.runId;
  });
// A reset resumes every thread the limit cut short at once, so the wake sweeps orphans before it dispatches. T3 may
// resume some a little later, or one may be too young to judge, so it also asks tt-reap to sweep after it.
// It waits on a channel nothing signals, so only the timeout ends the wait; T3 keeps the wait across restarts.
const wake = workflow(
  "tt-wake",
  { version: 1, payload: Wake },
  Effect.fn(function* (payload) {
    yield* title(`Wake at ${new Date(payload.until).toISOString().slice(0, 16)}Z: ${payload.reason}`);
    yield* tags(["factory", "wake"]);
    const now = yield* step(
      "now",
      { returns: Schema.Number },
      Effect.try({ try: () => Date.now(), catch: (error) => new Error(String(error)) }),
    );
    const minutes = Math.ceil((payload.until - now) / MINUTE);
    if (minutes > 0) yield* wait("until", { channel: "tt-wake-never", timeout: `${minutes} minutes`, returns: Schema.Null });
    if (payload.sweep) {
      yield* step("ask-sweep", { returns: Schema.Void }, askForSweep);
      yield* step("reap", { returns: Schema.String }, script("live-implementers.ts"));
    }
    const runId = yield* step(
      "dispatch",
      { returns: Schema.String },
      Effect.gen(function* () {
        const started = yield* start(
          dispatch,
          { scheduledAt: new Date().toISOString() },
          { key: `wake/${payload.until}/${payload.reason}` },
        );
        return started.runId;
      }),
    );
    // A wake after an implement run is routine: skipped keeps it off the page (dispatch's own run shows what it did).
    if (!payload.sweep) return yield* skip(`dispatch ${runId} started`);
    return { dispatch: runId };
  }),
);

// ---------- Review → rework → risk → merge, for every opened PR ----------

// Shared by the automatic trigger and the manual re-review; runs in the calling workflow's body.
// `features` is fixed per workflow version, so older versions replay exactly the steps they journaled.
/**
 * What sets one review version apart from the one before it. The behaviour every registered version shares is the code
 * itself; `git log -L` on this file has the history of each part (the body check, verify rounds, light and docs-only
 * reviews, class inventories, accepted disputes, review pool places, rating once per set of edits, kept merge answers).
 */
type ReviewFeatures = {
  /**
   * v17 (rereview v16): `merge-main.ts` merges main into a conflicting PR and resolves what needs no judgement (the
   * lockfile, dependency lists, import lists, lines both sides only added) before any agent is started. It pushes only
   * when nothing is left and the full check passes; otherwise the conflict goes to `rework-light` as before. A push
   * that changed the PR's own edits is reviewed on the new head before anything else.
   */
  mechanicalMerge?: boolean;
  /**
   * v18 (rereview v17): a conflict agent that stops before pushing says `unfinished` and gets one more go by itself. A
   * conflict no agent resolved posts the agent's notes on the PR and asks retry, resolved or hold, instead of v17's
   * silent `ready-for-human` label and stopped run, which named no way back.
   */
  conflictQuestion?: boolean;
  /**
   * v19 (rereview v18): checks the CI fixes leave red, or that a CI fix disputes, are posted on the PR and asked about the
   * same way (retry, resolved or hold), instead of v18's silent label and stopped run (#154 sat five days).
   */
  checksQuestion?: boolean;
  /**
   * v20 (rereview v19): `review-gate.ts` chooses round 1's model, Astra for a dangerous, large or complex PR and Sol for
   * the rest, and asks the `review-rater` agent about those its rules leave open. The choice is posted on the PR.
   */
  reviewerGate?: boolean;
};
const REVIEW_POOL = "tt-review";
const REVIEW_PLACES = 2;
/**
 * Runs a review agent holding one of `REVIEW_PLACES` places in the `tt-review` pool only while it works, so a run waiting
 * on CI, the merge question or an escalation keeps no review from starting.
 */
const placed = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> => within(REVIEW_POOL, { limit: REVIEW_PLACES }, effect);
const ESCALATION_CHOICES = ["rework", "skip-review", "hold"];
/** What a human answers when the agents cannot get a PR past a conflict or red checks. */
const UNBLOCK_CHOICES = ["retry", "resolved", "hold"];
/** How a held PR goes on; `<first>` is what the human does before. */
const RESUME_REVIEW =
  'To pick it up later, <first>, and start a review again with `t3 workflow start tt-rereview --key pr/<n>/<attempt> --input \'{"url":"<pr url>","title":"<title>"}\'`.';
const CONFLICT_FINDING =
  "- The PR conflicts with `main`. Merge `origin/main` into the branch and resolve the conflicts, keeping both sides' intent. Never hand-merge `bun.lock`: take main's and run `bun install` to regenerate it. Run the full check, commit the merge and push.";
const DISPUTE_CHOICES = ["accept-dispute", "rework", "skip-review", "hold"];
/**
 * What a review rework returns from v12 on: each disputed finding spelled out, so the question can name it. A `fixed`
 * reply has none, and a `disputed` one that leaves them out still reaches the human, so both keys may be absent.
 */
const DisputedRework = Schema.Struct({
  outcome: Schema.Literals(["fixed", "disputed"]),
  notes: Schema.String,
  disputes: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        finding: Schema.String,
        why: Schema.String,
        ifAccepted: Schema.String,
        ifFixed: Schema.String,
      }),
    ),
  ),
  commentUrl: Schema.optionalKey(Schema.String),
});
type Dispute = { finding: string; why: string; ifAccepted: string; ifFixed: string };
const disputeLines = (disputes: readonly Dispute[]) =>
  disputes.map(
    (d, i) =>
      `${i + 1}. ${d.finding}\n   Why rework disputes it: ${d.why}\n   If you accept: ${d.ifAccepted}\n   To fix it anyway: ${d.ifFixed}`,
  );
const rulingComment = (round: number, disputes: readonly Dispute[], reason: string, light: boolean) => {
  const [these, them] = disputes.length === 1 ? ["this finding", "it"] : ["these findings", "them"];
  const next = light
    ? `A light review has one round: no later round reviews the rework. Settled:`
    : `Later rounds treat ${them} as settled:`;
  return [
    `<!-- factory:ruling round=${round} -->`,
    `A human accepted rework's dispute of ${these} from review round ${round}. ${next}`,
    "",
    ...disputes.map((d) => `- ${d.finding}`),
    ...(reason === "" ? [] : ["", `Reason: ${reason}`]),
  ].join("\n");
};
const settledScope = (settled: readonly string[]) =>
  `A human accepted rework's dispute of these findings (see the \`<!-- factory:ruling\` comments). They are settled and every other earlier finding is unsettled. Do not verify the settled ones, and do not raise them again: ${settled.map((f) => `"${f}"`).join("; ")}.`;
// Round 1 (and every round of older versions) reviews the whole PR against origin/main.
const FULL_REVIEW_SCOPE =
  "Review the whole PR against `origin/main`. In round 2 and later, read the previous `<!-- factory:review` comment and the replies to it first.";
/** The findings a later round answers for. Once a human settled some, every sentence of the scope leaves those out. */
type EarlierBlocker = "earlier Blocking finding" | "earlier unsettled Blocking finding";
const verifyScope = (sha: string, head = "HEAD", blocker: EarlierBlocker = "earlier Blocking finding") =>
  `This is a **verify round**. Read the previous \`<!-- factory:review\` comment and the replies to it, then review only the rework: \`git diff ${sha}..${head}\`. For each ${blocker}, say whether it is fixed. Block only on an ${blocker} that is still unfixed, or on a bug this diff itself introduces; do not re-review unchanged code.`;
// v10: what became of the previous round's rework inventory, as the verify round's reviewer is told it.
type InventoryStatus =
  | { kind: "accepted"; round: number; key: string; head: string }
  | { kind: "incomplete"; round: number; key: string; head: string; problems: string[] }
  | { kind: "none"; round: number; reason: string };
const pinnedHead = (head: string) =>
  `Review exactly the commit GitHub has as the PR head, \`${head}\`: run \`git fetch origin\` and \`git checkout --detach ${head}\`, and \`git rev-parse HEAD\` must print it. A commit that exists only in a local checkout is not part of the PR: never review one.`;
const inventoryScope = (status: InventoryStatus, head: string, blocker: EarlierBlocker) => {
  const round = `The round ${status.round} rework`;
  switch (status.kind) {
    case "accepted":
      return status.head === head
        ? `${round}'s class inventory (the comment starting \`<!-- factory:rework round=${status.round} key=${status.key}\`) passed \`rework-inventory.ts\` for this head. Start from it: re-run each **Enumerated by** command.`
        : `${round}'s class inventory (the comment starting \`<!-- factory:rework round=${status.round} key=${status.key}\`) passed \`rework-inventory.ts\` for \`${status.head}\`, but GitHub's head is now \`${head}\`: more commits landed after it. Re-run its **Enumerated by** commands, and verify the later commits yourself.`;
    case "incomplete":
      return `${round}'s class inventory failed \`rework-inventory.ts\` even after a retry (${status.problems.join("; ")}). Do not rely on it: verify every ${blocker} yourself against the commits, sweeping each finding's whole class.`;
    case "none":
      return `${round} owes no class inventory (${status.reason}). Verify every ${blocker} yourself against the commits, sweeping each finding's whole class.`;
  }
};
/** v10's scope: the round's own scope on the head GitHub reports, plus what became of the previous inventory. */
const pinnedScope = (round: number, previous: string, head: string, status: InventoryStatus | undefined, settled: readonly string[]) => {
  const blocker: EarlierBlocker = settled.length === 0 ? "earlier Blocking finding" : "earlier unsettled Blocking finding";
  return [
    round > 1 && previous !== "" ? verifyScope(previous, head, blocker) : FULL_REVIEW_SCOPE,
    pinnedHead(head),
    ...(round > 1 && status ? [inventoryScope(status, head, blocker)] : []),
    ...(settled.length === 0 ? [] : [settledScope(settled)]),
  ].join(" ");
};
const numbered = (findings: readonly string[]) => findings.map((f, i) => `${i + 1}. ${f}`).join("\n");
/** The checker's arguments: the workflow's check step and the rework's brief name the same command. */
const inventoryCheckArgs = (number: number, round: number, count: number, key: string) => [
  String(number),
  String(round),
  String(count),
  key,
];
const INVENTORY_CHECKER = join(FACTORY, "scripts", "rework-inventory.ts");
/** Step 4 of the rework brief. The deployed checker: a PR branch that predates `rework-inventory.ts` does not have it. */
const inventoryBrief = (stepNumber: number, number: number, round: number, count: number, key: string) =>
  [
    `${stepNumber}. Post the **class inventory** as one PR comment, after any push. The next reviewer re-runs each \`Enumerated by\` command, so make it the command that lists every case, not the ones you fixed. One \`### Finding <n>\` section for each of the ${count} findings above, numbered as they are, and no other:`,
    "",
    "   ```markdown",
    `   <!-- factory:rework round=${round} key=${key} head=<full 40-character SHA of the commit you pushed> -->`,
    "",
    "   ### Finding 1: <the finding, in a few words>",
    "",
    "   - **Rule:** <the broken rule, not the example>",
    "   - **Enumerated by:** `<command, script or test that lists every case>`",
    "   - **Found:** <n> <what>",
    "   - **Fixed:** <n>",
    "   - **Variants:** <three or more the reviewer did not name; each is a test>",
    "     - <one variant per item, a `-`, `*`, `+` or `1.` list nested under the label, or put them on its line separated by `;`>",
    "   ```",
    "",
    `   The head is the one GitHub has: \`git rev-parse HEAD\` after the push, equal to \`gh pr view --json headRefOid --jq .headRefOid\`. \`Found\` and \`Fixed\` match. Done when \`bun ${INVENTORY_CHECKER} ${inventoryCheckArgs(number, round, count, key).join(" ")}\` prints \`"ok":true\`. That is the deployed checker, which this branch may not contain; run it from anywhere. The workflow runs it too and sends an incomplete inventory back to you once.`,
  ].join("\n");
const BODY_FIX_ATTEMPTS = 2;
// Pulls the root checkout and redeploys a changed workflow file, under the lock deploy.ts also takes, so overlapping merges,
// the nightly and a manual deploy take turns. A failed pull fails the step (the run pauses; `t3 workflow resume` retries).
const SYNC_AND_DEPLOY = () => script("sync.ts");
const CHECK_FIX_ATTEMPTS = 2;

/**
 * What resolving a conflict did: nothing, moved the head, or moved it with a mechanical merge that changed the PR's own
 * edits, which are reviewed again.
 */
type Resolved = "no-conflict" | "moved" | "edits-changed";
// Resolves a conflict with main: `merge-main.ts` first (v17), else a rework agent. Anything but "no-conflict" means the
// head changed, so the caller goes round again for fresh checks. Names steps `${tag}-…`.
const resolveConflicts = (pr: { url: string; title?: string }, tag: string, features: ReviewFeatures) =>
  Effect.gen(function* () {
    // GitHub computes mergeability lazily: ask a few times until it is no longer UNKNOWN.
    const mergeable = () =>
      run("sh", [
        "-c",
        `for i in 1 2 3 4 5 6; do m=$(gh pr view '${pr.url}' --json mergeable --jq .mergeable); [ "$m" != UNKNOWN ] && break; sleep 10; done; echo "$m"`,
      ]);
    const before = yield* step(`${tag}-mergeable`, { returns: Schema.String }, mergeable());
    if (before !== "CONFLICTING") return "no-conflict" as Resolved;
    if (features.mechanicalMerge) {
      // v17: no agent for a conflict that needs no judgement. Anything the script leaves goes to the agent below.
      const merged = JSON.parse(
        yield* step(`${tag}-merge-main`, { returns: Schema.String }, script("merge-main.ts", [String(prNumber(pr.url))])),
      ) as { outcome: string; resolved: string[]; left: string[]; reason?: string; previous?: string; edited?: boolean };
      if (merged.outcome === "pushed") {
        yield* step(
          `${tag}-merge-main-comment`,
          { returns: Schema.Void },
          pullRequests.comment(
            { project: PROJECT, url: pr.url },
            `<!-- factory:merge-main ${tag} -->\nMerged \`main\` without an agent (\`merge-main.ts\`); the full check passed on the merge. Resolved: ${merged.resolved.map((f) => `\`${f}\``).join(", ") || "nothing (main merged cleanly)"}.`,
          ),
        );
        // GitHub can report the old head for a while after a push, and the review reads the head from it.
        yield* step(
          `${tag}-await-head`,
          { returns: Schema.String },
          run("sh", [
            "-c",
            `for i in 1 2 3 4 5 6 7 8 9 10 11 12; do h=$(gh pr view '${pr.url}' --json headRefOid --jq .headRefOid); ` +
              `[ -n "$h" ] && [ "$h" != '${merged.previous}' ] && echo "$h" && exit 0; sleep 10; done; ` +
              `echo "GitHub still reports ${merged.previous} as the head" >&2; exit 1`,
          ]),
        );
        return (merged.edited === false ? "moved" : "edits-changed") as Resolved;
      }
    }
    let guidance = "";
    let notes = "";
    let retriedUnfinished = false;
    for (let attempt = 1; ; attempt++) {
      // The first attempt keeps v17's step names, so a run that resumes on v18 replays it.
      const suffix = attempt === 1 ? "" : `-${attempt}`;
      const earlier =
        notes === ""
          ? ""
          : `\n- An earlier conflict agent on this PR stopped with these notes (start again from the PR's current head, as step 1 says; leave its worktree alone, it may hold an uncommitted merge): ${notes}`;
      const spec = yield* step(
        `${tag}-conflict-brief${suffix}`,
        { returns: AgentSpec },
        loadAgent("rework-light", {
          prUrl: pr.url,
          round: `conflicts ${tag}`,
          findings: `${CONFLICT_FINDING}${guidance === "" ? "" : `\n- Human guidance: ${guidance}`}${earlier}`,
        }),
      );
      const fix = yield* placed(
        agent(`${tag}-conflict-fix${suffix}`, {
          ...agentOptions(spec),
          returns: Schema.Struct({
            outcome: features.conflictQuestion
              ? Schema.Literals(["fixed", "disputed", "unfinished"])
              : Schema.Literals(["fixed", "disputed"]),
            notes: Schema.String,
          }),
        }),
      );
      if (fix.value.outcome === "fixed") return "moved" as Resolved;
      if (!features.conflictQuestion) {
        yield* step(
          `${tag}-conflict-escalate`,
          { returns: Schema.String },
          run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
        );
        return yield* stop("rework could not resolve conflicts with main");
      }
      notes = fix.value.notes;
      // An agent whose turn ended before it pushed (a check still queued, say) gets one more go by itself.
      if (fix.value.outcome === "unfinished" && !retriedUnfinished) {
        retriedUnfinished = true;
        continue;
      }
      const what = fix.value.outcome === "unfinished" ? "did not finish" : "could not resolve it";
      yield* step(
        `${tag}-conflict-comment${suffix}`,
        { returns: Schema.Void },
        pullRequests.comment(
          { project: PROJECT, url: pr.url },
          [
            `<!-- factory:conflict-unresolved ${tag}${suffix} -->`,
            `This PR conflicts with \`main\` and the conflict agent ${what}. Its notes:`,
            "",
            ...notes.split("\n").map((line) => `> ${line}`),
            "",
            "The review run is waiting for your answer to its question (T3: Needs you):",
            "",
            "- **retry**: a fresh agent merges `main` again; what you write as the reason guides it.",
            "- **resolved**: you merged `main` into the branch and pushed; the run checks for conflicts again and goes on.",
            `- **hold**: the run stops and the PR gets \`ready-for-human\`. ${RESUME_REVIEW.replace("<first>", "resolve the conflict, push")}`,
          ].join("\n"),
        ),
      );
      const answer = yield* ask(`${tag}-conflict-question${suffix}`, {
        kind: "escalation",
        title: `"${pr.title ?? pr.url}" conflicts with main and the conflict agent ${what} (its notes are on the PR). retry (a fresh agent; your reason guides it), resolved (you pushed the merge yourself), or hold?`,
        choices: UNBLOCK_CHOICES,
        data: { pr: pr.url, notes },
        timeout: "14 days",
      });
      const choice = Option.isNone(answer) ? "hold" : answer.value.choice;
      if (choice === "resolved") return "moved" as Resolved;
      if (choice === "hold") {
        yield* step(
          `${tag}-conflict-hold-label${suffix}`,
          { returns: Schema.String },
          run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
        );
        return yield* stop("held: conflicts with main");
      }
      guidance = Option.isSome(answer) ? (answer.value.reason?.trim() ?? "") : "";
    }
  });

const DOCS_ONLY_NOTE = "docs only: no agent review or risk rating";
type ReviewSize = { light: boolean; docsOnly?: boolean; reason?: string; head?: string };

// A rework's class inventory, checked against the head GitHub has. An incomplete one goes back once to an agent that may
// only fix what is missing; whatever that agent answers (fixed, disputed, nothing new), the inventory is checked again,
// and one that still fails is recorded in `gaps` for the merge question.
const checkReworkInventory = (input: {
  pr: { url: string };
  round: number;
  count: number;
  key: string;
  findings: readonly string[];
  suffix: string;
  gaps: string[];
}) =>
  Effect.gen(function* () {
    const { pr, round, count, key, suffix } = input;
    const number = prNumber(pr.url);
    const check = (attempt: number) =>
      Effect.gen(function* () {
        const out = yield* step(
          `inventory-check-${round}-${attempt}${suffix}`,
          { returns: Schema.String },
          script("rework-inventory.ts", inventoryCheckArgs(number, round, count, key)),
        );
        return JSON.parse(out) as { ok: boolean; problems: string[]; head: string };
      });
    let result = yield* check(1);
    let retryDisputed = "";
    if (!result.ok) {
      const spec = yield* step(
        `load-inventory-fix-${round}-1${suffix}`,
        { returns: AgentSpec },
        loadAgent("rework-inventory", {
          prUrl: pr.url,
          round,
          problems: result.problems.map((p) => `- ${p}`).join("\n"),
          findings: numbered(input.findings),
          inventory: inventoryBrief(3, number, round, count, key),
        }),
      );
      const fix = yield* placed(
        agent(`inventory-fix-${round}-1${suffix}`, {
          ...agentOptions(spec),
          returns: Schema.Struct({ outcome: Schema.Literals(["fixed", "disputed"]), notes: Schema.String }),
        }),
      );
      if (fix.value.outcome === "disputed") retryDisputed = fix.value.notes.slice(0, 300) || "(no reason given)";
      result = yield* check(2);
    }
    if (result.ok) return { kind: "accepted", round, key, head: result.head } as InventoryStatus;
    const first = result.problems[0] ?? "no problem reported";
    input.gaps.push(
      `round ${round} rework's class inventory is still incomplete (${result.problems.length} problems, first: ${first})${retryDisputed === "" ? "" : `; the inventory retry disputed: ${retryDisputed}`}`,
    );
    return { kind: "incomplete", round, key, head: result.head, problems: result.problems } as InventoryStatus;
  });

const Rating = Schema.Struct({
  impact: Schema.Literals(["small", "medium", "large"]),
  rollback: Schema.Literals(["low", "medium", "high"]),
  timing: Schema.Boolean,
  restart: Schema.Boolean,
  agreement: Schema.Boolean,
  calculations: Schema.Boolean,
  reason: Schema.String,
});
type ModelChoice = { instance: string; model: string };
/** The model `review-gate.ts` chooses for round 1, or undefined for the reviewer's own (Sol). */
const gatedModel = (pr: { url: string }, astra: ModelChoice, suffix: string) =>
  Effect.gen(function* () {
    const number = String(prNumber(pr.url));
    const gate = JSON.parse(yield* step(`reviewer-gate${suffix}`, { returns: Schema.String }, script("review-gate.ts", [number])));
    let rating: unknown = null;
    if (gate.choice === "rate") {
      const spec = yield* step(`load-rater${suffix}`, { returns: AgentSpec }, loadAgent("review-rater", { prUrl: pr.url }));
      // A rater that fails must not stop the review: without a rating the PR gets Astra.
      const rated = yield* placed(agent.try(`rate-review${suffix}`, { ...agentOptions(spec), returns: Rating }));
      if (rated.outcome !== "failed") rating = rated.value;
    }
    const settled = JSON.parse(
      yield* step(
        `reviewer-chosen${suffix}`,
        { returns: Schema.String },
        script("review-gate.ts", [number, "--record", JSON.stringify({ gate, rating })]),
      ),
    );
    return settled.choice === "astra" ? { instanceId: astra.instance, model: astra.model } : undefined;
  });

// The body check and review rounds. `suffix` keeps step names unique when a run reviews a second head (an empty suffix
// keeps the names every older version journaled). A docs-only PR stops after the body check.
const reviewRounds = (
  pr: { url: string; title: string },
  config: {
    throttle: { maxReviewRounds: number };
    review: { lightModel: string; laterRounds?: ModelChoice; gate?: { astra: ModelChoice } };
  },
  size: ReviewSize,
  // `settled`: findings whose dispute a human accepted. Every later round is told not to raise them again, so a run
  // that reviews twice passes the same list.
  // `gated`: review-gate.ts chooses round 1's model.
  options: { suffix: string; docsOnly: boolean; settled: string[]; gated: boolean },
) =>
  Effect.gen(function* () {
    const number = prNumber(pr.url);
    const humanAgent = "rework-human";
    // A light review gets one round; a failed one is reworked once and goes on to checks and the merge question.
    let maxRounds: number = size.light ? 1 : config.throttle.maxReviewRounds;
    let guidance = "";
    let reviewNote = size.light ? `light review (${size.reason})` : "";
    let reviewPassed = true;
    let lastHead = "";
    // Round by round: what became of the last rework's inventory, and the unresolved ones the merge question will name.
    let lastInventory: InventoryStatus | undefined;
    const inventoryGaps: string[] = [];
    const { settled } = options;
    if (options.docsOnly) reviewNote = DOCS_ONLY_NOTE;

    for (let round = 1; ; round++) {
      // Mechanical PR body rules go straight to rework, so no reviewer round is spent on them.
      // The check runs once more after the last fix; a body still failing then goes to a human.
      for (let attempt = 1; attempt <= BODY_FIX_ATTEMPTS + 1; attempt++) {
        const body = JSON.parse(
          yield* step(
            `body-check-${round}-${attempt}${options.suffix}`,
            { returns: Schema.String },
            script("pr-body-check.ts", [String(number)]),
          ),
        );
        if (body.ok) break;
        if (attempt > BODY_FIX_ATTEMPTS) {
          yield* step(
            `body-escalate-${round}${options.suffix}`,
            { returns: Schema.String },
            run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
          );
          return yield* stop(`PR body still fails pr-body-check.ts after ${BODY_FIX_ATTEMPTS} fixes`);
        }
        const fixSpec = yield* step(
          `load-body-fix-${round}-${attempt}${options.suffix}`,
          { returns: AgentSpec },
          loadAgent("rework-light", {
            prUrl: pr.url,
            round,
            findings: (body.problems as string[]).map((p) => `- PR body: ${p}`).join("\n"),
          }),
        );
        const fix = yield* placed(
          agent(`body-fix-${round}-${attempt}${options.suffix}`, {
            ...agentOptions(fixSpec),
            returns: Schema.Struct({ outcome: Schema.Literals(["fixed", "disputed"]), notes: Schema.String }),
          }),
        );
        if (fix.value.outcome === "disputed") {
          yield* step(
            `escalate-body-dispute${options.suffix}`,
            { returns: Schema.String },
            run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
          );
          return yield* stop("rework disputed a PR body rule");
        }
      }

      if (options.docsOnly) {
        reviewPassed = false;
        break;
      }

      const previousHead = lastHead;
      lastHead = yield* step(
        `reviewed-head-${round}${options.suffix}`,
        { returns: Schema.String },
        run("gh", ["pr", "view", pr.url, "--json", "headRefOid", "--jq", ".headRefOid"]),
      );
      const scope = pinnedScope(round, previousHead, lastHead, lastInventory, settled);
      const reviewSpec = yield* step(
        `load-reviewer-${round}${options.suffix}`,
        { returns: AgentSpec },
        loadAgent("reviewer", { prUrl: pr.url, round, scope }),
      );
      const reviewOptions = agentOptions(reviewSpec);
      const chosen =
        round === 1 && options.gated && config.review.gate ? yield* gatedModel(pr, config.review.gate.astra, options.suffix) : undefined;
      const review = yield* placed(
        agent(`review-${round}${options.suffix}`, {
          ...reviewOptions,
          // Round 1, light or full, runs on the reviewer's own model unless the gate chose Astra, and later rounds on
          // `review.laterRounds`. A config
          // journaled before `laterRounds` existed leaves every round on the reviewer's own model.
          ...(round > 1 && config.review.laterRounds
            ? { model: { instanceId: config.review.laterRounds.instance, model: config.review.laterRounds.model } }
            : chosen
              ? { model: chosen }
              : {}),
          returns: Schema.Struct({
            verdict: Schema.Literals(["pass", "fail"]),
            findings: Schema.Array(Schema.String),
          }),
        }),
      );
      if (review.value.verdict === "pass") break;

      const findings = review.value.findings.map((f) => `- ${f}`).join("\n");
      if (round >= maxRounds && !size.light) {
        const answer = yield* ask(`out-of-rounds-${round}${options.suffix}`, {
          kind: "escalation",
          title: `"${pr.title}" still fails review after ${round} rounds. rework (your reason guides it, one more round), skip-review (go on to checks and the merge question), or hold?`,
          choices: ESCALATION_CHOICES,
          data: { pr: pr.url, findings: review.value.findings },
          timeout: "14 days",
        });
        const choice = Option.isNone(answer) ? "hold" : answer.value.choice;
        if (choice === "hold") {
          yield* step(
            `rounds-hold-label-${round}${options.suffix}`,
            { returns: Schema.String },
            run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
          );
          return yield* stop(`held after ${round} review rounds`);
        }
        if (choice === "skip-review") {
          reviewNote = `review skipped by a human after ${round} rounds`;
          reviewPassed = false;
          break;
        }
        maxRounds++;
        guidance = Option.isSome(answer) ? (answer.value.reason?.trim() ?? "") : "";
      }

      const withGuidance = guidance === "" ? findings : `${findings}\n- Human guidance on these findings: ${guidance}`;
      // Only a plain `rework` owes a class inventory; a human's guidance or ruling may ask for something else.
      const owesInventory = guidance === "";
      const inventoryKey = owesInventory
        ? yield* step(
            `inventory-key-${round}${options.suffix}`,
            { returns: Schema.String },
            Effect.try({ try: () => randomUUID().slice(0, 8), catch: (error) => new Error(String(error)) }),
          )
        : "";
      const count = review.value.findings.length;
      const reworkSpec = yield* step(
        `load-rework-${round}${options.suffix}`,
        { returns: AgentSpec },
        loadAgent(guidance === "" ? "rework" : humanAgent, {
          prUrl: pr.url,
          round,
          findings: owesInventory ? numbered(review.value.findings) : withGuidance,
          ...(owesInventory ? { inventory: inventoryBrief(4, number, round, count, inventoryKey) } : {}),
        }),
      );
      const reworkReturns = DisputedRework;
      const rework = yield* placed(agent(`rework-${round}${options.suffix}`, { ...agentOptions(reworkSpec), returns: reworkReturns }));
      if (rework.value.outcome === "disputed") {
        const { disputes = [], commentUrl = "" } = rework.value as { disputes?: readonly Dispute[]; commentUrl?: string };
        const named = disputes.length === 0 ? "(rework named none; read its PR reply)" : disputes.map((d) => d.finding).join("; ");
        // accept-dispute settles findings by name, so a dispute that names none offers nothing to accept.
        const acceptable = disputes.length > 0;
        const accepting = size.light
          ? "a light review has one round, so no reviewer looks at the rework again: checks and the merge question come next"
          : "the next round re-reviews the rest of the rework";
        const disputedCount = disputes.length === 0 ? "review findings" : `${disputes.length} of ${count} review findings`;
        const overrule = acceptable
          ? `accept-dispute (you agree; ${accepting}), rework (you overrule; your reason tells it what to do)`
          : "rework (your reason tells it what to do)";
        const answer = yield* ask(`disputed-${round}${options.suffix}`, {
          kind: "escalation",
          title: `Rework disputes ${disputedCount} on "${pr.title}": ${named}. ${overrule}, skip-review (go on to checks and the merge question), or hold?`,
          choices: acceptable ? DISPUTE_CHOICES : ESCALATION_CHOICES,
          data: {
            pr: pr.url,
            dispute: commentUrl || "(rework gave no comment URL; read its PR reply)",
            disputed: disputeLines(disputes),
            fixed: rework.value.notes,
            findings: review.value.findings,
          },
          timeout: "14 days",
        });
        const choice = Option.isNone(answer) ? "hold" : answer.value.choice;
        const reason = Option.isSome(answer) ? (answer.value.reason?.trim() ?? "") : "";
        if (choice === "accept-dispute") {
          yield* step(
            `ruling-${round}${options.suffix}`,
            { returns: Schema.String },
            run("gh", ["pr", "comment", pr.url, "--body", rulingComment(round, disputes, reason, size.light)]),
          );
          settled.push(...disputes.map((d) => d.finding));
          // This round's rework is the one verified next: an older round's inventory says nothing about it.
          lastInventory = { kind: "none", round, reason: "it disputed a finding and a human accepted the dispute" };
          if (size.light) {
            reviewNote = `light review (${size.reason}); round 1 findings reworked, a human accepted rework's dispute`;
            reviewPassed = false;
            break;
          }
          continue;
        }
        if (choice === "hold") {
          yield* step(
            `dispute-hold-label-${round}${options.suffix}`,
            { returns: Schema.String },
            run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
          );
          return yield* stop("held after rework disputed a finding");
        }
        if (choice === "skip-review") {
          reviewNote = "review skipped by a human after a disputed finding";
          reviewPassed = false;
          break;
        }
        const ruling = `A human overruled your dispute: ${reason || "Fix the findings as written."}`;
        const insistSpec = yield* step(
          `load-insisted-rework-${round}${options.suffix}`,
          { returns: AgentSpec },
          loadAgent(humanAgent, { prUrl: pr.url, round, findings: `${findings}\n- ${ruling}` }),
        );
        const insisted = yield* placed(
          agent(`insisted-rework-${round}${options.suffix}`, {
            ...agentOptions(insistSpec),
            returns: reworkReturns,
          }),
        );
        if (insisted.value.outcome === "disputed") {
          yield* step(
            `insisted-dispute-label-${round}${options.suffix}`,
            { returns: Schema.String },
            run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
          );
          return yield* stop("rework disputed the human's ruling");
        }
      }
      lastInventory = !owesInventory
        ? { kind: "none", round, reason: "it followed a human's guidance" }
        : rework.value.outcome !== "fixed"
          ? { kind: "none", round, reason: "it disputed a finding and a human ruled on it" }
          : yield* checkReworkInventory({
              pr,
              round,
              count,
              key: inventoryKey,
              findings: review.value.findings,
              suffix: options.suffix,
              gaps: inventoryGaps,
            });
      if (size.light) {
        reviewNote = `light review (${size.reason}); round 1 findings reworked without a second round`;
        reviewPassed = false;
        break;
      }
    }
    return { note: [reviewNote, ...inventoryGaps].filter((n) => n !== "").join("; "), passed: reviewPassed };
  });

const reviewPullRequest = (pr: { url: string; title: string }, features: ReviewFeatures) =>
  Effect.gen(function* () {
    const number = prNumber(pr.url);
    yield* waitWhilePaused;
    // Factory PRs open as drafts; one a human opened is turned into one, so review pushes start no CI.
    yield* step("to-draft", { returns: Schema.String }, run("sh", ["-c", `gh pr ready '${pr.url}' --undo 2>&1 || true`]));
    const humanAgent = "rework-human";

    const config = JSON.parse(yield* step("config", { returns: Schema.String }, readConfig));
    const size: ReviewSize = JSON.parse(yield* step("pr-size", { returns: Schema.String }, script("review-size.ts", [String(number)])));
    // Docs can't break the app and a human merges every PR: no agent reads them. mergeWithRework re-decides this for
    // every head it is about to ask about, and sends a head that is no longer docs only through review and risk.
    const docsOnly = size.docsOnly === true;
    const settled: string[] = [];
    const gated = features.reviewerGate === true;
    const reviewAgain = (suffix: string, newSize: ReviewSize) =>
      reviewRounds(pr, config, newSize, { suffix, docsOnly: false, settled, gated });
    const first = yield* reviewRounds(pr, config, size, { suffix: "", docsOnly, settled, gated });

    // Resolve conflicts while the PR is still a draft, so CI runs once on the merged result. Docs only has no reviewer;
    // `mergeWithRework` sizes its head again.
    const conflict = yield* resolveConflicts(pr, "pre-ready", features);
    const reviewed = conflict === "edits-changed" && !docsOnly ? yield* reviewMerged(pr, "pre-ready", first, reviewAgain) : first;

    // Review is done: CI runs from here on (check.yml and maestro.yml skip draft PRs).
    yield* step("mark-ready", { returns: Schema.String }, run("sh", ["-c", `gh pr ready '${pr.url}' 2>&1 || true`]));
    // Give GitHub time to register the new check runs before waiting on them.
    yield* sleep("ci-registers", "90 seconds");
    return yield* mergeWithRework(pr, config, features, {
      note: reviewed.note,
      passed: reviewed.passed,
      humanAgent,
      docsOnly,
      reviewAgain,
    });
  });

type Review = { note: string; passed: boolean };
type ReviewAgain = (suffix: string, size: ReviewSize) => ReturnType<typeof reviewRounds>;
/**
 * Reviews the head `merge-main.ts` pushed when the merge changed the PR's edits (v17): sized again, as it is the head
 * now. What the earlier review left for the merge question stays.
 */
const reviewMerged = (pr: { url: string }, tag: string, earlier: Review, reviewAgain: ReviewAgain) =>
  Effect.gen(function* () {
    const size: ReviewSize = JSON.parse(
      yield* step(`${tag}-merged-size`, { returns: Schema.String }, script("review-size.ts", [String(prNumber(pr.url))])),
    );
    const reviewed = yield* reviewAgain(`@merge-${tag}`, size);
    const note = [earlier.note, "reviewed again after merge-main.ts changed the PR's edits", reviewed.note];
    return { note: note.filter((n) => n !== "").join("; "), passed: earlier.passed && reviewed.passed };
  });

type ReviewedPr = { url: string; title: string };
type RiskLevel = "low" | "medium" | "high" | "unrated";
type Merged = { merged: "auto" | "human"; risk: RiskLevel };

const reworkResult = Schema.Struct({ outcome: Schema.Literals(["fixed", "disputed"]), notes: Schema.String });

/** A check as `pullRequests.read` lists it, from the same read of the PR that `pullRequests.wait` judges. */
type PrCheck = { name: string; status: string; url?: string | null; required?: boolean; placeholder?: boolean };

/**
 * The checks that make `pullRequests.wait` answer `failing`, one `name: link` a line, chosen as T3's `standingOf` chooses
 * them: no placeholders, only the required checks when any is required, then those that failed, were cancelled or need
 * action. `gh pr checks` cannot list them: it files a cancelled job under `cancel` and a startup failure under `pending`.
 */
const failingChecks = (checks: ReadonlyArray<PrCheck>) => {
  const real = checks.filter((check) => check.placeholder !== true);
  const counted = real.some((check) => check.required === true) ? real.filter((check) => check.required === true) : real;
  return counted
    .filter((check) => ["failure", "cancelled", "action-required"].includes(check.status))
    .map((check) => (check.url ? `${check.name}: ${check.url}` : check.name))
    .join("\n");
};

/**
 * Red checks no CI fix turned green, or that the fix disputed: posts what fails and the last fix's notes on the PR and asks.
 * Returns on retry or resolved; hold, or no answer in time, labels the PR and stops the run.
 */
const askAboutRedChecks = (pr: ReviewedPr, at: string, red: { failing: string; notes: string; disputed: boolean }) =>
  Effect.gen(function* () {
    const what = red.disputed ? "the CI fix says the fault is not the PR's or needs your decision" : "the CI fixes did not turn them green";
    yield* step(
      `red-checks-comment-${at}`,
      { returns: Schema.Void },
      pullRequests.comment(
        { project: PROJECT, url: pr.url },
        [
          `<!-- factory:red-checks ${at} -->`,
          `Checks fail on this PR and ${what}:`,
          "",
          red.failing || "(`gh pr checks` lists them)",
          "",
          ...(red.notes === "" ? [] : ["The last CI fix's notes:", "", ...red.notes.split("\n").map((line) => `> ${line}`), ""]),
          "The review run is waiting for your answer to its question (T3: Needs you):",
          "",
          "- **retry**: a fresh agent fixes the checks; what you write as the reason guides it.",
          "- **resolved**: you pushed a fix or ran the checks again; the run waits for them and goes on once they are green.",
          `- **hold**: the run stops and the PR gets \`ready-for-human\`. ${RESUME_REVIEW.replace("<first>", "fix the checks, push")}`,
        ].join("\n"),
      ),
    );
    const answer = yield* ask(`red-checks-question-${at}`, {
      kind: "escalation",
      title: `Checks fail on "${pr.title}" and ${what} (details are on the PR). retry (a fresh agent; your reason guides it), resolved (you pushed a fix or ran them again), or hold?`,
      choices: UNBLOCK_CHOICES,
      data: { pr: pr.url, failing: red.failing, notes: red.notes },
      timeout: "14 days",
    });
    const choice = Option.isNone(answer) ? "hold" : answer.value.choice;
    if (choice === "hold") {
      yield* step(
        `red-checks-hold-label-${at}`,
        { returns: Schema.String },
        run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
      );
      return yield* stop("held: checks failing");
    }
    return { choice, guidance: Option.isSome(answer) ? (answer.value.reason?.trim() ?? "") : "" };
  });

// Each pass: wait for checks, send red ones to rework, resolve a conflict with main, rate the risk, then merge or ask.
// The human can answer `rework` with a reason: it goes to a rework agent and the pass starts again.
// `review.passed` is false when a human skipped review or a light review's findings were never re-reviewed.
// A conflict is resolved before the risk agent, so a head about to change is never rated, and a rating stands while
// `pr-edits.ts` finds the PR's edits the same as the rated ones. A merge answer outlives a conflict fix that keeps the
// edits, on green checks. Every head can change between passes (pre-ready conflicts, CI rework, conflicts, human
// feedback), so each pass sizes the head it is about to ask about, a head that stopped being docs only is reviewed
// (`reviewAgain`), and a docs-only merge only merges that exact head. A mechanical merge that changed the PR's edits is
// reviewed again too, and no earlier merge answer stands for it.
const mergeWithRework = (
  pr: ReviewedPr,
  config: { autoMerge: { enabled: boolean } },
  features: ReviewFeatures,
  review: {
    note: string;
    passed: boolean;
    humanAgent: string;
    /** Whether the PR was docs only when it was sized. */
    docsOnly: boolean;
    reviewAgain: ReviewAgain;
  },
) =>
  Effect.gen(function* () {
    const number = prNumber(pr.url);
    const ref = { project: PROJECT, url: pr.url };
    let merged: Merged | undefined;
    let docsOnly = review.docsOnly;
    let note = review.note;
    let passed = review.passed;
    /** The last rating and the commits it was given for (`base` and `head`, "" when unread, which `pr-edits.ts` never finds the same). */
    let rated: { base: string; head: string; level: RiskLevel } | undefined;
    /** The human answered merge on the last pass, and a conflict fix sent the run round again. */
    let answeredMerge = false;

    for (let pass = 1; merged === undefined; pass++) {
      let standing = yield* pullRequests.wait(`await-checks-${pass}`, ref, { until: "checks", timeout: "3 hours" });
      if (Option.isNone(standing) || standing.value.state !== "open") return yield* stop("PR no longer open");

      // A red check goes back to rework before anyone is asked to merge. With `checksQuestion`, checks no fix turned green are
      // asked about: each retry allows one more fix, and the question comes back while they stay red.
      let allowed = CHECK_FIX_ATTEMPTS;
      let guidance = "";
      let notes = "";
      for (let attempt = 1; standing.value.checks === "failing"; attempt++) {
        if (attempt > allowed && !features.checksQuestion) {
          yield* step(
            `escalate-red-checks-${pass}`,
            { returns: Schema.String },
            run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
          );
          return yield* stop("checks still failing after the CI fixes");
        }
        const failing = yield* step(
          `list-failing-${pass}-${attempt}`,
          { returns: Schema.String },
          features.checksQuestion
            ? pullRequests.read(ref).pipe(Effect.map((detail) => failingChecks(detail.checks)))
            : // `gh pr checks` exits non-zero while a check fails, so `|| true` keeps its output.
              run("sh", [
                "-c",
                `gh pr checks '${pr.url}' --json name,bucket,link --jq '.[] | select(.bucket == "fail") | .name + ": " + .link' || true`,
              ]),
        );
        let disputed = false;
        if (attempt <= allowed) {
          const earlier = features.checksQuestion && notes !== "" ? `\n- The CI fix before this one left these notes: ${notes}` : "";
          const fixSpec = yield* step(
            `load-check-fix-${pass}-${attempt}`,
            { returns: AgentSpec },
            loadAgent("rework", {
              prUrl: pr.url,
              round: `CI ${pass}.${attempt}`,
              findings: `- These CI checks fail. Read their logs (\`gh run view <run-id> --log-failed\`), find the cause and fix it:\n${failing || "  (run `gh pr checks` to list them)"}${guidance === "" ? "" : `\n- Human guidance: ${guidance}`}${earlier}`,
            }),
          );
          const fix = yield* placed(agent(`check-fix-${pass}-${attempt}`, { ...agentOptions(fixSpec), returns: reworkResult }));
          notes = fix.value.notes;
          disputed = fix.value.outcome === "disputed";
          if (disputed && !features.checksQuestion) {
            yield* step(
              `escalate-check-dispute-${pass}`,
              { returns: Schema.String },
              run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
            );
            return yield* stop("rework disputed a failing check");
          }
        }
        if (disputed || attempt > allowed) {
          const answer = yield* askAboutRedChecks(pr, `${pass}-${attempt}`, { failing, notes, disputed });
          // An answer to retry allows one more fix; after resolved, checks still red are asked about, not fixed.
          allowed = answer.choice === "retry" ? attempt + 1 : attempt;
          guidance = answer.guidance;
          if (answer.choice === "retry") continue;
        }
        standing = yield* pullRequests.wait(`recheck-${pass}-${attempt}`, ref, { until: "checks", timeout: "3 hours" });
        if (Option.isNone(standing) || standing.value.state !== "open") return yield* stop("PR no longer open");
      }

      // The head this pass asks about: still docs only, or reviewed like any other PR before anyone is asked.
      let docsHead = "";
      if (docsOnly) {
        const now: ReviewSize = JSON.parse(
          yield* step(`docs-size-${pass}`, { returns: Schema.String }, script("review-size.ts", [String(number)])),
        );
        if (now.docsOnly === true && now.head) {
          docsHead = now.head;
        } else {
          docsOnly = false;
          const reviewed = yield* review.reviewAgain(`@head-${pass}`, now);
          note = reviewed.note === "" ? `reviewed after the head stopped being docs only (${now.reason})` : reviewed.note;
          passed = reviewed.passed;
          // Review may have pushed: fresh checks, then the risk agent on the reviewed head.
          continue;
        }
      }

      // Main may have moved while checks ran (parallel tickets): resolve, then go round again for fresh checks, before the
      // risk agent, so a head about to change is never rated.
      const conflict = yield* resolveConflicts(pr, `pass-${pass}`, features);
      if (conflict === "edits-changed" && !docsOnly) {
        ({ note, passed } = yield* reviewMerged(pr, `pass-${pass}`, { note, passed }, review.reviewAgain));
        // An answer given for the edits before this merge says nothing about these.
        answeredMerge = false;
      }
      if (conflict !== "no-conflict") continue;

      const checklist = JSON.parse(
        yield* step(`checklist-${pass}`, { returns: Schema.String }, script("risk-checklist.ts", [String(number)])),
      );
      let edits = { base: "", head: "", same: false };
      if (!docsOnly) {
        const since = rated?.head ? [rated.base, rated.head] : [];
        edits = JSON.parse(yield* step(`pr-edits-${pass}`, { returns: Schema.String }, script("pr-edits.ts", [String(number), ...since])));
      }
      let level: RiskLevel;
      if (docsOnly) {
        // A docs-only head gets no risk agent: its risk is "unrated", which never auto-merges and never reads as low.
        level = "unrated";
      } else if (rated !== undefined && edits.same) {
        level = rated.level;
      } else {
        const risk = yield* placed(
          agent(`risk-${pass}`, {
            ...agentOptions(
              yield* step(
                `load-risk-${pass}`,
                { returns: AgentSpec },
                loadAgent("risk", { prUrl: pr.url, checklist: JSON.stringify(checklist, null, 2) }),
              ),
            ),
            returns: Schema.Struct({ level: Schema.Literals(["low", "medium", "high"]) }),
          }),
        );
        level = risk.value.level;
        rated = { base: edits.base, head: edits.head, level };
      }

      const autoMerge = config.autoMerge.enabled && passed && checklist.eligible && level === "low" && standing.value.checks === "passing";
      if (autoMerge) {
        yield* step(`auto-merge-${pass}`, { returns: Schema.Void }, pullRequests.act(ref, "merge", { mergeMethod: "squash" }));
        merged = { merged: "auto", risk: level };
        break;
      }

      // The human's merge answer stands for edits that are still the ones rated, on green checks.
      const kept = answeredMerge && edits.same && standing.value.checks === "passing";
      answeredMerge = false;
      let choice = "merge";
      let reason: string | undefined;
      if (kept) {
        yield* step(
          `kept-merge-answer-${pass}`,
          { returns: Schema.Void },
          pullRequests.comment(
            ref,
            `<!-- factory:kept-merge-answer pass=${pass} -->\nMerging on the earlier merge answer: main was merged in to resolve a conflict, the PR's edits are unchanged (\`pr-edits.ts\`) and checks are green.`,
          ),
        );
      } else {
        const decision = yield* ask(`ask-merge-${pass}`, {
          kind: "merge",
          title: `Merge "${pr.title}"? risk ${level}, checks ${standing.value.checks}, ${checklist.changedLines} lines changed, ${checklist.deletedFiles} files deleted${checklist.guardProblems?.length ? `, ⚠ ${checklist.guardProblems.join("; ")}` : ""}${note ? `, ${note}` : ""}. Pick rework and give a reason to send it back.`,
          choices: ["merge", "rework", "hold"],
          data: { pr: pr.url, risk: level, checklist, ...(docsOnly ? { head: docsHead } : {}) },
          timeout: "14 days",
        });
        if (Option.isNone(decision) || decision.value.choice === "hold") return yield* stop("held for a human");
        choice = decision.value.choice;
        reason = decision.value.reason;
      }
      if (choice === "merge") {
        const late = yield* resolveConflicts(pr, `merge-${pass}`, features);
        if (late === "edits-changed" && !docsOnly) {
          ({ note, passed } = yield* reviewMerged(pr, `merge-${pass}`, { note, passed }, review.reviewAgain));
          continue;
        }
        if (late !== "no-conflict") {
          answeredMerge = true;
          continue;
        }
        if (docsOnly) {
          // Merge only the head that was sized docs only; a newer head goes round again to be sized.
          const result = yield* step(
            `docs-merge-${pass}`,
            { returns: Schema.String },
            run("sh", [
              "-c",
              `gh pr merge '${pr.url}' --squash --match-head-commit '${docsHead}' 2>&1 && echo merged || ` +
                `{ [ "$(gh pr view '${pr.url}' --json headRefOid --jq .headRefOid)" != '${docsHead}' ] && echo moved || exit 1; }`,
            ]),
          );
          if (result.endsWith("moved")) continue;
        } else {
          yield* step(`do-merge-${pass}`, { returns: Schema.Void }, pullRequests.act(ref, "merge", { mergeMethod: "squash" }));
        }
        merged = { merged: "human", risk: level };
        break;
      }

      const feedback = reason?.trim() || "No reason given: read the newest human comments on the PR and address them.";
      yield* step(
        `feedback-comment-${pass}`,
        { returns: Schema.Void },
        pullRequests.comment(ref, `<!-- factory:human-feedback pass=${pass} -->\n**Sent back by a human:** ${feedback}`),
      );
      const feedbackSpec = yield* step(
        `load-feedback-rework-${pass}`,
        { returns: AgentSpec },
        loadAgent(review.humanAgent, { prUrl: pr.url, round: `human ${pass}`, findings: `- ${feedback}` }),
      );
      const rework = yield* placed(agent(`feedback-rework-${pass}`, { ...agentOptions(feedbackSpec), returns: reworkResult }));
      if (rework.value.outcome === "disputed") {
        yield* step(
          `escalate-feedback-dispute-${pass}`,
          { returns: Schema.String },
          run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
        );
        return yield* stop("rework disputed the human's feedback");
      }
    }

    // Agent briefs and factory.json are read from the root checkout, and T3 runs the deployed workflow file: bring both
    // up to date now rather than at the nightly.
    yield* step("sync-and-deploy", { returns: Schema.String }, SYNC_AND_DEPLOY());

    // The merge may unblock the next ticket: dispatch now instead of at the next 10-minute tick.
    yield* step(
      "dispatch-next",
      { returns: Schema.String },
      Effect.gen(function* () {
        const started = yield* start(dispatch, { scheduledAt: new Date().toISOString() }, { key: `after-merge/${number}` });
        return started.runId;
      }),
    );
    return merged;
  });

// No run-wide concurrency: each agent takes a place in the review pool instead (`placed`).
const reviewWorkflow = (version: number, features: ReviewFeatures, triggered: boolean) =>
  workflow(
    "tt-review",
    {
      version,
      payload: PullRequest,
      triggers: triggered ? [pullRequests.opened({ project: PROJECT })] : [],
      asks: { merge: "Merge decision", escalation: "Review escalation" },
    },
    Effect.fn(function* (pr) {
      yield* title(`Review: ${pr.title}`);
      yield* subject(pr);
      yield* tags(["factory", "review"]);
      return yield* reviewPullRequest(pr, features);
    }),
  );

// Manual re-review after a human unblocks an escalated PR:
// t3 workflow start tt-rereview --key pr/<n>/<attempt> --input '{"url":"<pr url>","title":"<title>"}'
const rereviewWorkflow = (version: number, features: ReviewFeatures) =>
  workflow(
    "tt-rereview",
    {
      version,
      payload: Schema.Struct({ url: Schema.String, title: Schema.String }),
      asks: { merge: "Merge decision", escalation: "Review escalation" },
    },
    Effect.fn(function* (pr) {
      yield* title(`Re-review: ${pr.title}`);
      yield* subject(pr.url);
      yield* tags(["factory", "review"]);
      yield* step(
        "unescalate",
        { returns: Schema.String },
        run("sh", ["-c", `gh pr edit '${pr.url}' --remove-label ready-for-human || true`]),
      );
      return yield* reviewPullRequest(pr, features);
    }),
  );

// A new version keeps the one before it registered until its runs finish (T3 refuses to drop a version with unfinished
// runs); delete it once `t3 workflow list` shows none of its runs still open.
reviewWorkflow(16, {}, false);
reviewWorkflow(17, { mechanicalMerge: true }, false);
reviewWorkflow(18, { mechanicalMerge: true, conflictQuestion: true }, false);
reviewWorkflow(19, { mechanicalMerge: true, conflictQuestion: true, checksQuestion: true }, false);
reviewWorkflow(20, { mechanicalMerge: true, conflictQuestion: true, checksQuestion: true, reviewerGate: true }, true);
rereviewWorkflow(15, {});
rereviewWorkflow(16, { mechanicalMerge: true });
rereviewWorkflow(17, { mechanicalMerge: true, conflictQuestion: true });
rereviewWorkflow(18, { mechanicalMerge: true, conflictQuestion: true, checksQuestion: true });
rereviewWorkflow(19, { mechanicalMerge: true, conflictQuestion: true, checksQuestion: true, reviewerGate: true });

// ---------- Nightly: sync, budget, sampled scoring, gated retro ----------

const ScorerLabel = Schema.Literals(["excellent", "good", "needs-work", "poor"]);
const Score = Schema.Struct({ prUrl: Schema.String, codeQuality: ScorerLabel, efficiency: ScorerLabel, reasons: Schema.String });

/** `gateReport` (v6): once enough PRs went through the reviewer gate, `gate-report.ts` files how Astra and Sol did. */
const nightlyWorkflow = (version: number, features: { gateReport?: boolean }, triggered: boolean) =>
  workflow(
    "tt-nightly",
    { version, payload: Tick, triggers: triggered ? [daily("03:30")] : [] },
    Effect.fn(function* (tick) {
      const day = tick.scheduledAt.slice(0, 10);
      yield* title(`Factory nightly ${day}`);
      yield* tags(["factory", "nightly"]);
      if (yield* step("paused", { returns: Schema.Boolean }, readPaused)) return yield* stop("factory paused");

      yield* step("sync-and-deploy", { returns: Schema.String }, SYNC_AND_DEPLOY());
      yield* step("prune-worktrees", { returns: Schema.String }, script("prune-worktrees.ts"));

      const budget = JSON.parse(yield* step("budget", { returns: Schema.String }, script("actions-budget.ts")));
      if (budget.warn) {
        yield* step(
          "budget-issue",
          { returns: Schema.String },
          run("sh", [
            "-c",
            `gh issue list --state open --search "Actions cache near limit in:title" --json number --jq length | grep -qx 0 && gh issue create --title "Actions cache near limit" --label ready-for-human --body '${JSON.stringify(budget.usage).replace(/'/g, "")}' || echo exists`,
          ]),
        );
      }

      const paused = yield* step(
        "paused-runs",
        { returns: Schema.Number },
        runs({ status: "paused" }).pipe(Effect.map((list) => list.length)),
      );
      const metrics = JSON.parse(yield* step("metrics", { returns: Schema.String }, script("metrics.ts", [String(paused)])));

      if (features.gateReport) yield* step("gate-report", { returns: Schema.String }, script("gate-report.ts"));

      const scores: (typeof Score.Type)[] = [];
      for (const [index, prUrl] of (metrics.sample as string[]).entries()) {
        const spec = yield* step(`load-scorer-${index}`, { returns: AgentSpec }, loadAgent("scorer", { prUrl }));
        const graded = yield* agent.try(`score-${index}`, {
          ...agentOptions(spec),
          returns: Schema.Struct({ codeQuality: ScorerLabel, efficiency: ScorerLabel, reasons: Schema.String }),
        });
        if (graded.outcome === "failed") continue;
        const score = { prUrl, ...graded.value };
        scores.push(score);
        yield* step(`save-score-${index}`, { returns: Schema.Void }, store.entry(`tt/scores/${day}/${index}`, Score).set(score));
      }

      const failing = scores.filter(
        (s) => s.codeQuality === "needs-work" || s.codeQuality === "poor" || s.efficiency === "needs-work" || s.efficiency === "poor",
      );
      if (!metrics.trip && failing.length === 0) return yield* stop("no retro signals");

      const gateSpec = yield* step(
        "load-retro-gate",
        { returns: AgentSpec },
        loadAgent("retro-gate", { signals: JSON.stringify(metrics.signals, null, 2), scores: JSON.stringify(failing, null, 2) }),
      );
      const gate = yield* agent("retro-gate", {
        ...agentOptions(gateSpec),
        returns: Schema.Struct({ retroNeeded: Schema.Boolean, focus: Schema.String, evidence: Schema.Array(Schema.String) }),
      });
      if (!gate.value.retroNeeded) return yield* stop("gate: no retro needed");

      const retroSpec = yield* step(
        "load-retro",
        { returns: AgentSpec },
        loadAgent("retro", { focus: gate.value.focus, evidence: gate.value.evidence.join("\n") }),
      );
      const retro = yield* agent("retro", {
        ...agentOptions(retroSpec),
        returns: Schema.Struct({ prUrl: Schema.NullOr(Schema.String) }),
      });
      return { retroPr: retro.value.prUrl };
    }),
  );

nightlyWorkflow(5, {}, false);
nightlyWorkflow(6, { gateReport: true }, true);
