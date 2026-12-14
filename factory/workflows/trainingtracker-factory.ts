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
      const brief = match[2].replace(/\{\{(\w+)\}\}/g, (_, key) => String(known[key] ?? `{{${key}}}`));
      return {
        brief: `${brief.trim()}\n\nRepository: ${PROJECT} (GitHub XScythe/trainingtracker). Skills live in factory/skills.`,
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

// v2: the agent pushes a branch and hands back the PR text; the workflow opens the PR as a draft itself,
// so a factory PR never starts CI before review. v1 stays registered, untriggered, until its runs finish.
workflow(
  "tt-implement",
  { version: 1, payload: Ticket },
  Effect.fn(function* (ticket) {
    yield* title(`Implement #${ticket.number} ${ticket.title}`);
    yield* subject(ticket.url);
    yield* tags(["factory", "implement"]);

    yield* step("claim", { returns: Schema.String }, run("gh", ["issue", "edit", ticket.url, "--add-assignee", "@me"]));

    const spec = yield* step(
      "load-implementer",
      { returns: AgentSpec },
      loadAgent("implementer", { issueUrl: ticket.url, issueNumber: ticket.number }),
    );
    const built = yield* agent.try("implement", {
      ...agentOptions(spec),
      issue: { project: PROJECT, url: ticket.url },
      returns: Schema.Struct({ prUrl: Schema.NullOr(Schema.String), summary: Schema.String }),
    });

    if (built.outcome === "failed" || built.value.prUrl === null) {
      yield* step("release", { returns: Schema.String }, run("gh", ["issue", "edit", ticket.url, "--remove-assignee", "@me"]));
      return yield* stop(built.outcome === "failed" ? `implementer failed: ${built.reason}` : "escalated to a human");
    }
    // The PR's own `tt-review` run starts from the pullRequests.opened trigger.
    return { prUrl: built.value.prUrl };
  }),
);

const Handoff = Schema.Struct({
  branch: Schema.NullOr(Schema.String),
  title: Schema.String,
  body: Schema.String,
  summary: Schema.String,
});

const implementBody = (features: { limitAware: boolean; wakes?: boolean }) =>
  Effect.fn(function* (ticket: typeof Ticket.Type) {
    // v4: the implementer slot frees when this run ends, so it asks for a dispatch a minute later (once this run has
    // ended and no longer counts as active). A spent usage limit instead wakes the factory at the reset.
    const dispatchSoon = (why: string) =>
      features.wakes
        ? step(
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
          )
        : Effect.succeed("");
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
      if (!features.limitAware)
        return yield* stop(built.outcome === "failed" ? `implementer failed: ${built.reason}` : "escalated to a human");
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
            if (features.wakes) yield* step("wake-at-reset", { returns: Schema.String }, wakeAtReset(limit.until));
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
        if (features.limitAware) {
          const pushed = yield* run("git", ["ls-remote", "--heads", "origin", `refs/heads/${handoff.branch!}`]);
          if (pushed === "")
            return yield* Effect.fail(new Error(`branch ${handoff.branch!} is not on origin: push it with wip-branch.ts push`));
        }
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

// v3 records a spent usage limit instead of failing the ticket (read from the failed attempt's own thread), and treats
// `branch: null` as an escalation only when the ticket carries `ready-for-human`. The agent continues an earlier
// attempt's pushed branch itself (`wip-branch.ts`).
workflow("tt-implement", { version: 2, payload: Ticket }, implementBody({ limitAware: false }));
workflow("tt-implement", { version: 3, payload: Ticket }, implementBody({ limitAware: true }));
// v4 asks for a dispatch when it ends, and a usage limit wakes the factory at its reset (tt-wake).
const implement = workflow("tt-implement", { version: 4, payload: Ticket }, implementBody({ limitAware: true, wakes: true }));

// ---------- Dispatch: starts implement runs for ready tickets, throttled ----------

const dispatchBody = (features: { pauseGate: boolean; liveCap: boolean; limitGate?: boolean; asksForSweep?: boolean }) =>
  Effect.fn(function* () {
    if (features.pauseGate && (yield* step("paused", { returns: Schema.Boolean }, readPaused))) return yield* skip("factory paused");
    if (features.limitGate) {
      const limited = yield* step("limited", { returns: Schema.String }, readLimited);
      if (limited !== "") return yield* skip(limited);
    }
    const config = JSON.parse(yield* step("config", { returns: Schema.String }, readConfig));
    if (!config.throttle.dispatchEnabled) return yield* skip("dispatch disabled in factory.json");

    const active = yield* step(
      "active",
      { returns: Schema.Number },
      runs({ workflow: implement }).pipe(Effect.map((list) => list.filter((r) => !ENDED.includes(r.status)).length)),
    );
    // v4: implementer threads outlive their runs when T3 resumes a turn the usage limit cut short. Stop those
    // orphans, then count the runs plus the live implementer threads no implement run stands for (a thread a run
    // owns is that run's slot, counted once). Without a census nothing starts: a failed listing is not "zero live".
    let unrepresented = 0;
    if (features.liveCap) {
      const census = JSON.parse(yield* step("live", { returns: Schema.String }, script("live-implementers.ts")));
      // v6: tt-reap no longer sweeps every tick, so what this census could not settle is handed to it.
      if (features.asksForSweep && census.settled !== true) yield* step("ask-sweep", { returns: Schema.Void }, askForSweep);
      if (typeof census.unrepresented !== "number")
        return yield* skip(`live implementer census unavailable: ${census.error ?? "no count"}`);
      unrepresented = census.unrepresented;
    }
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

// v2 adds `concurrency: 1`, so the 10-minute tick and a post-merge start never pick tickets at the same time.
// v3 skips while the factory is paused. v4 stops orphaned agent threads and caps live implementer threads
// (live-implementers.ts). Older versions stay registered, untriggered, until their runs finish.
workflow("tt-dispatch", { version: 1, payload: Tick }, dispatchBody({ pauseGate: false, liveCap: false }));
workflow("tt-dispatch", { version: 2, payload: Tick, concurrency: 1 }, dispatchBody({ pauseGate: false, liveCap: false }));
workflow("tt-dispatch", { version: 3, payload: Tick, concurrency: 1 }, dispatchBody({ pauseGate: true, liveCap: false }));
// v5 skips while a Claude usage limit is in force (`tt/limited-until`, recorded by usage-limit.ts).
workflow("tt-dispatch", { version: 4, payload: Tick, concurrency: 1 }, dispatchBody({ pauseGate: true, liveCap: true }));
workflow("tt-dispatch", { version: 5, payload: Tick, concurrency: 1 }, dispatchBody({ pauseGate: true, liveCap: true, limitGate: true }));
// v6 is started by events (a merge, an implement run ending, a usage-limit reset, `pause.ts off`); its hourly tick only
// backs them up, for a ticket a human labels `ready-for-agent` (GitHub cannot notify this host). A census that settled
// less than everything asks tt-reap for a sweep.
const dispatch = workflow(
  "tt-dispatch",
  { version: 6, payload: Tick, triggers: [every("1 hour")], concurrency: 1 },
  dispatchBody({ pauseGate: true, liveCap: true, limitGate: true, asksForSweep: true }),
);

// ---------- Reap: orphaned agent threads and spent usage limits, between dispatch ticks ----------

// A T3 restart or a usage-limit reset resumes every interrupted thread at once; waiting for the next dispatch tick
// left duplicates running for up to 10 minutes and drove the host to load 77 on 2026-12-06. Runs while paused too.
workflow(
  "tt-reap",
  { version: 1, payload: Tick, concurrency: 1 },
  Effect.fn(function* () {
    const census = JSON.parse(yield* step("reap", { returns: Schema.String }, script("live-implementers.ts")));
    const limit = JSON.parse(yield* step("usage-limit", { returns: Schema.String }, script("usage-limit.ts", ["--record"])));
    return { reaped: (census.reaped ?? []).length, limitedUntil: limit.until ?? null };
  }),
);

// v2 sweeps (about 17 CPU-seconds) only when it has a reason: the T3 server restarted (on that tick and the next, as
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
const reapBody = (features: { resumesLimited: boolean }) =>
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
    // v3: resume the runs a limit paused (and, from resume-limited.ts's own rules, those a silent stall paused). Not while the factory is paused or a limit is still in force (a weekly one
    // outlasts a 5-hour one): the resumed agent would only spend its two attempts again. In force is what this sweep's
    // scan found, saved or not, as much as what the store holds.
    let resumed: string[] = [];
    if (
      features.resumesLimited &&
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
    if (reaped === 0 && resumed.length === 0) return yield* skip(`swept (${why}): ${left || "nothing to stop"}`);
    return { why, reaped, limitedUntil: limit.until ?? null, ...(left ? { left } : {}), ...(resumed.length > 0 ? { resumed } : {}) };
  });
workflow("tt-reap", { version: 2, payload: Tick, concurrency: 1 }, reapBody({ resumesLimited: false }));
workflow("tt-reap", { version: 3, payload: Tick, triggers: [every("2 minutes")], concurrency: 1 }, reapBody({ resumesLimited: true }));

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
type ReviewFeatures = {
  bodyCheck: boolean;
  mergeLoop: boolean;
  /** Ask the human (merge kind "escalation") instead of stopping when review runs out of rounds or rework disputes. */
  escalationQuestions: boolean;
  /** Rounds after the first review only the rework since the last reviewed head. */
  verifyRounds: boolean;
  /** Small PRs outside protected paths get a single review round. */
  lightReview: boolean;
  /** PRs stay drafts (no CI) through review; the run marks them ready once review is done. */
  draftUntilReviewed: boolean;
  /** Runs wait at their start while the factory is paused. */
  pauseGate: boolean;
  /** The run turns the PR into a draft first and cancels its running PR checks, whatever the PR was opened as. */
  draftAtStart: boolean;
  /** v7: convert a PR a human opened as non-draft, without cancelling anything (factory PRs open as drafts). */
  convertToDraft: boolean;
  /** v7: a PR that conflicts with main goes to rework (merge main in, regenerate bun.lock) before CI and before merging. */
  resolveConflicts: boolean;
  /**
   * v8 (rereview v7): round 1, light or full, runs on the reviewer's own model and later rounds on `review.laterRounds`.
   * Older versions keep their routing: a light round 1 on `review.lightModel`, every other round on the reviewer's model.
   */
  laterRoundsModel: boolean;
  /**
   * v9 (rereview v8): a docs-only PR skips the reviewer, rework and risk agents: body check, CI, then the merge question.
   * Every merge also pulls the root checkout and redeploys the workflow file when it changed.
   */
  docsFastPath: boolean;
  /**
   * v10 (rereview v9): a plain review rework owes a class inventory comment, bound to this round of this run (a key the
   * run mints) and to the head it pushed; `rework-inventory.ts` checks it, an incomplete one goes back once, and one that
   * is still incomplete reaches the merge question. Every reviewer round is pinned to the head GitHub has and told what
   * became of the inventory.
   */
  reworkInventory: boolean;
  /**
   * v12 (rereview v11): a review rework that disputes returns each disputed finding with its reason, what accepting it
   * means and what fixing it anyway would take, and links its PR comment. The question names them and adds
   * `accept-dispute`: the human agrees, the ruling is posted on the PR, and the next round re-reviews the rest of the
   * rework with those findings settled, without another rework agent. A light review has no next round: it goes on to
   * checks and the merge question. A dispute that names no finding is asked without `accept-dispute`.
   */
  acceptDispute: boolean;
  /**
   * v13 (rereview v12): no run-wide concurrency. Each agent holds one of `REVIEW_PLACES` places in the `tt-review` pool
   * only while it works, so a run waiting on CI, the merge question or an escalation keeps no review from starting.
   * Older versions' `concurrency` is the same pool, so their open runs and v13's share the places.
   */
  agentPlaces?: boolean;
  /**
   * v14 (rereview v13): the risk agent rates a head once. A conflict with main is resolved before the rating instead of
   * after it (v13 rated, found main had moved, fixed the conflict and rated again), and a pass whose PR diff is the same
   * as the last rated one (`gh pr diff` through `git patch-id --stable`) keeps that rating. A diff that cannot be read
   * is rated again.
   */
  rateOnce?: boolean;
  /**
   * v15 (rereview v14): "the same" is decided by `pr-edits.ts` from the commits themselves. v14's patch id ignored
   * whitespace, line endings and where an edit was, so a rework could keep a stale rating, and it covered context lines,
   * so main editing next to the PR's change forced a new one.
   */
  rateByEdits?: boolean;
  /**
   * v16 (rereview v15): a merge answer outlives a conflict fix that keeps the PR's edits. When the human answered merge,
   * main had moved and the conflict fix left the edits `pr-edits.ts` finds the same as the rated ones, with checks green,
   * the run merges without asking again and says so on the PR. Changed edits, red checks or a docs-only head ask again.
   */
  keepMergeAnswer?: boolean;
};
const REVIEW_POOL = "tt-review";
const REVIEW_PLACES = 2;
/** Runs a review agent holding a place in the review pool when `agentPlaces` is on; as it was otherwise. */
const placed =
  (features: { agentPlaces?: boolean }) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    features.agentPlaces === true ? within(REVIEW_POOL, { limit: REVIEW_PLACES }, effect) : effect;
const ESCALATION_CHOICES = ["rework", "skip-review", "hold"];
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

// Sends a PR that conflicts with main to rework, then waits for GitHub to see it mergeable. Names steps `${tag}-…`.
const resolveConflicts = (pr: { url: string }, tag: string, features: { agentPlaces?: boolean } = {}) =>
  Effect.gen(function* () {
    // GitHub computes mergeability lazily: ask a few times until it is no longer UNKNOWN.
    const mergeable = () =>
      run("sh", [
        "-c",
        `for i in 1 2 3 4 5 6; do m=$(gh pr view '${pr.url}' --json mergeable --jq .mergeable); [ "$m" != UNKNOWN ] && break; sleep 10; done; echo "$m"`,
      ]);
    const before = yield* step(`${tag}-mergeable`, { returns: Schema.String }, mergeable());
    if (before !== "CONFLICTING") return false;
    const spec = yield* step(
      `${tag}-conflict-brief`,
      { returns: AgentSpec },
      loadAgent("rework-light", {
        prUrl: pr.url,
        round: `conflicts ${tag}`,
        findings:
          "- The PR conflicts with `main`. Merge `origin/main` into the branch and resolve the conflicts, keeping both sides' intent. Never hand-merge `bun.lock`: take main's and run `bun install` to regenerate it. Run the full check, commit the merge and push.",
      }),
    );
    const fix = yield* placed(features)(
      agent(`${tag}-conflict-fix`, {
        ...agentOptions(spec),
        returns: Schema.Struct({ outcome: Schema.Literals(["fixed", "disputed"]), notes: Schema.String }),
      }),
    );
    if (fix.value.outcome === "disputed") {
      yield* step(
        `${tag}-conflict-escalate`,
        { returns: Schema.String },
        run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
      );
      return yield* stop("rework could not resolve conflicts with main");
    }
    return true;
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
  agentPlaces?: boolean;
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
      const fix = yield* placed(input)(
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

// The body check and review rounds. `suffix` keeps step names unique when a run reviews a second head (an empty suffix
// keeps the names every older version journaled). A docs-only PR stops after the body check.
const reviewRounds = (
  pr: { url: string; title: string },
  features: ReviewFeatures,
  config: { throttle: { maxReviewRounds: number }; review: { lightModel: string; laterRounds?: { instance: string; model: string } } },
  size: ReviewSize,
  options: { suffix: string; docsOnly: boolean },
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
    // Findings whose dispute a human accepted: every later round is told not to raise them again.
    const settled: string[] = [];
    if (options.docsOnly) reviewNote = DOCS_ONLY_NOTE;

    for (let round = 1; ; round++) {
      // Mechanical PR body rules go straight to rework, so no reviewer round is spent on them.
      // The check runs once more after the last fix; a body still failing then goes to a human.
      for (let attempt = 1; features.bodyCheck && attempt <= BODY_FIX_ATTEMPTS + 1; attempt++) {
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
        const fix = yield* placed(features)(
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
      if (features.verifyRounds) {
        lastHead = yield* step(
          `reviewed-head-${round}${options.suffix}`,
          { returns: Schema.String },
          run("gh", ["pr", "view", pr.url, "--json", "headRefOid", "--jq", ".headRefOid"]),
        );
      }
      const scope = features.reworkInventory
        ? pinnedScope(round, previousHead, lastHead, lastInventory, settled)
        : features.verifyRounds && round > 1 && previousHead !== ""
          ? verifyScope(previousHead)
          : FULL_REVIEW_SCOPE;
      const reviewSpec = yield* step(
        `load-reviewer-${round}${options.suffix}`,
        { returns: AgentSpec },
        loadAgent("reviewer", { prUrl: pr.url, round, scope }),
      );
      const reviewOptions = agentOptions(reviewSpec);
      const review = yield* placed(features)(
        agent(`review-${round}${options.suffix}`, {
          ...reviewOptions,
          ...(features.laterRoundsModel
            ? // A config journaled before `laterRounds` existed leaves every round on the reviewer's own model.
              round > 1 && config.review.laterRounds
              ? { model: { instanceId: config.review.laterRounds.instance, model: config.review.laterRounds.model } }
              : {}
            : size.light
              ? { model: { instanceId: reviewSpec.instance, model: config.review.lightModel } }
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
        if (!features.escalationQuestions) {
          yield* step(
            `escalate-rounds${options.suffix}`,
            { returns: Schema.String },
            run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
          );
          return yield* stop(`still failing review after ${round} rounds`);
        }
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
      const owesInventory = features.reworkInventory && guidance === "";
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
      const plainRework = Schema.Struct({ outcome: Schema.Literals(["fixed", "disputed"]), notes: Schema.String });
      // v12 asks for each dispute spelled out; older versions keep the schema they journaled.
      const reworkReturns = features.acceptDispute ? DisputedRework : plainRework;
      const rework = yield* placed(features)(
        agent(`rework-${round}${options.suffix}`, { ...agentOptions(reworkSpec), returns: reworkReturns }),
      );
      if (rework.value.outcome === "disputed") {
        if (!features.escalationQuestions) {
          yield* step(
            `escalate-dispute${options.suffix}`,
            { returns: Schema.String },
            run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
          );
          return yield* stop("rework disputed a finding");
        }
        const { disputes = [], commentUrl = "" } = rework.value as { disputes?: readonly Dispute[]; commentUrl?: string };
        const named = disputes.length === 0 ? "(rework named none; read its PR reply)" : disputes.map((d) => d.finding).join("; ");
        // accept-dispute settles findings by name, so a dispute that names none offers nothing to accept.
        const acceptable = features.acceptDispute && disputes.length > 0;
        const accepting = size.light
          ? "a light review has one round, so no reviewer looks at the rework again: checks and the merge question come next"
          : "the next round re-reviews the rest of the rework";
        const disputedCount = disputes.length === 0 ? "review findings" : `${disputes.length} of ${count} review findings`;
        const overrule = acceptable
          ? `accept-dispute (you agree; ${accepting}), rework (you overrule; your reason tells it what to do)`
          : "rework (your reason tells it what to do)";
        const answer = yield* ask(`disputed-${round}${options.suffix}`, {
          kind: "escalation",
          title: features.acceptDispute
            ? `Rework disputes ${disputedCount} on "${pr.title}": ${named}. ${overrule}, skip-review (go on to checks and the merge question), or hold?`
            : `Rework disputes review findings on "${pr.title}" (see its PR reply). rework (your reason tells it what to do), skip-review (go on to checks and the merge question), or hold?`,
          choices: acceptable ? DISPUTE_CHOICES : ESCALATION_CHOICES,
          data: features.acceptDispute
            ? {
                pr: pr.url,
                dispute: commentUrl || "(rework gave no comment URL; read its PR reply)",
                disputed: disputeLines(disputes),
                fixed: rework.value.notes,
                findings: review.value.findings,
              }
            : { pr: pr.url, findings: review.value.findings, rework: rework.value.notes },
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
        const ruling = features.acceptDispute
          ? `A human overruled your dispute: ${reason || "Fix the findings as written."}`
          : `A human ruled on your dispute: ${Option.isSome(answer) ? reason || "Fix the findings as written." : ""}`;
        const insistSpec = yield* step(
          `load-insisted-rework-${round}${options.suffix}`,
          { returns: AgentSpec },
          loadAgent(humanAgent, { prUrl: pr.url, round, findings: `${findings}\n- ${ruling}` }),
        );
        const insisted = yield* placed(features)(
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
      if (features.reworkInventory) {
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
                ...(features.agentPlaces === true ? { agentPlaces: true } : {}),
              });
      }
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
    if (features.pauseGate) yield* waitWhilePaused;
    if (features.convertToDraft) {
      yield* step("to-draft", { returns: Schema.String }, run("sh", ["-c", `gh pr ready '${pr.url}' --undo 2>&1 || true`]));
    }
    if (features.draftAtStart) {
      yield* step(
        "make-draft",
        { returns: Schema.String },
        run("sh", [
          "-c",
          // Review pushes must start no CI: drafts skip check.yml and maestro.yml, and runs already started are cancelled.
          `gh pr ready '${pr.url}' --undo 2>&1 || true; ` +
            `branch=$(gh pr view '${pr.url}' --json headRefName --jq .headRefName) && ` +
            `gh run list --branch "$branch" --event pull_request --json databaseId,status --jq '.[] | select(.status != "completed") | .databaseId' | ` +
            `while read -r id; do gh run cancel "$id" >/dev/null 2>&1 && echo "cancelled run $id"; done; true`,
        ]),
      );
    }
    const humanAgent = "rework-human";

    const config = JSON.parse(yield* step("config", { returns: Schema.String }, readConfig));
    const size = features.lightReview
      ? JSON.parse(yield* step("pr-size", { returns: Schema.String }, script("review-size.ts", [String(number)])))
      : { light: false };
    // Docs can't break the app and a human merges every PR: no agent reads them. mergeWithRework re-decides this for
    // every head it is about to ask about, and sends a head that is no longer docs only through review and risk.
    const docsOnly = features.docsFastPath && size.docsOnly === true;
    const reviewed = yield* reviewRounds(pr, features, config, size, { suffix: "", docsOnly });

    // Resolve conflicts while the PR is still a draft, so CI runs once on the merged result.
    if (features.resolveConflicts) yield* resolveConflicts(pr, "pre-ready", features);

    if (features.draftUntilReviewed) {
      // Review is done: CI runs from here on (check.yml and maestro.yml skip draft PRs).
      yield* step("mark-ready", { returns: Schema.String }, run("sh", ["-c", `gh pr ready '${pr.url}' 2>&1 || true`]));
      // Give GitHub time to register the new check runs before waiting on them.
      yield* sleep("ci-registers", "90 seconds");
    }
    return yield* features.mergeLoop
      ? mergeWithRework(pr, config, {
          note: reviewed.note,
          passed: reviewed.passed,
          humanAgent,
          resolveConflicts: features.resolveConflicts,
          ...(features.agentPlaces === true ? { agentPlaces: true } : {}),
          ...(features.rateOnce === true ? { rateOnce: true } : {}),
          ...(features.rateByEdits === true ? { rateByEdits: true } : {}),
          ...(features.keepMergeAnswer === true ? { keepMergeAnswer: true } : {}),
          ...(features.docsFastPath
            ? {
                docsFastPath: {
                  docsOnly,
                  reviewAgain: (pass: number, newSize: ReviewSize) =>
                    reviewRounds(pr, features, config, newSize, { suffix: `@head-${pass}`, docsOnly: false }),
                },
              }
            : {}),
        })
      : mergeOnce(pr, config);
  });

type ReviewedPr = { url: string; title: string };
type RiskLevel = "low" | "medium" | "high" | "unrated";
type Merged = { merged: "auto" | "human"; risk: RiskLevel };

// v2's ending, kept step for step so its runs replay: one checks wait, one risk call, merge or hold.
const mergeOnce = (pr: ReviewedPr, config: { autoMerge: { enabled: boolean } }) =>
  Effect.gen(function* () {
    const number = prNumber(pr.url);
    const ref = { project: PROJECT, url: pr.url };
    const standing = yield* pullRequests.wait("checks", ref, { until: "checks", timeout: "3 hours" });
    if (Option.isNone(standing) || standing.value.state !== "open") return yield* stop("PR no longer open");

    const checklist = JSON.parse(yield* step("checklist", { returns: Schema.String }, script("risk-checklist.ts", [String(number)])));
    const riskSpec = yield* step(
      "load-risk",
      { returns: AgentSpec },
      loadAgent("risk", { prUrl: pr.url, checklist: JSON.stringify(checklist, null, 2) }),
    );
    const risk = yield* agent("risk", {
      ...agentOptions(riskSpec),
      returns: Schema.Struct({ level: Schema.Literals(["low", "medium", "high"]) }),
    });

    const autoMerge = config.autoMerge.enabled && checklist.eligible && risk.value.level === "low" && standing.value.checks === "passing";
    if (autoMerge) {
      yield* step("auto-merge", { returns: Schema.Void }, pullRequests.act(ref, "merge", { mergeMethod: "squash" }));
      return { merged: "auto", risk: risk.value.level } as Merged;
    }

    const decision = yield* ask("merge", {
      kind: "merge",
      title: `Merge "${pr.title}"? risk ${risk.value.level}, checks ${standing.value.checks}`,
      choices: ["merge", "hold"],
      data: { pr: pr.url, risk: risk.value.level, checklist },
      timeout: "14 days",
    });
    if (Option.isNone(decision) || decision.value.choice !== "merge") return yield* stop("held for a human");
    yield* step("merge-pr", { returns: Schema.Void }, pullRequests.act(ref, "merge", { mergeMethod: "squash" }));
    return { merged: "human", risk: risk.value.level } as Merged;
  });

const reworkResult = Schema.Struct({ outcome: Schema.Literals(["fixed", "disputed"]), notes: Schema.String });

// v3's ending. Each pass: wait for checks, send red ones to rework, rate the risk, then merge or ask.
// The human can answer `rework` with a reason: it goes to a rework agent and the pass starts again.
// `review.passed` is false when a human skipped review or a light review's findings were never re-reviewed.
const mergeWithRework = (
  pr: ReviewedPr,
  config: { autoMerge: { enabled: boolean } },
  review: {
    note: string;
    passed: boolean;
    humanAgent: string;
    resolveConflicts: boolean;
    /** v13: each agent holds a place in the review pool while it works (`ReviewFeatures.agentPlaces`). */
    agentPlaces?: boolean;
    /** v14: resolve conflicts before the risk agent, and keep a rating while the PR diff is unchanged (`ReviewFeatures.rateOnce`). */
    rateOnce?: boolean;
    /** v15: the PR diff is compared by `pr-edits.ts` instead of a patch id (`ReviewFeatures.rateByEdits`). */
    rateByEdits?: boolean;
    /** v16: merge on an earlier merge answer while the PR's edits stay the same (`ReviewFeatures.keepMergeAnswer`). */
    keepMergeAnswer?: boolean;
    /**
     * v9: whether the PR was docs only when it was sized, and how to review a head that no longer is. Every head can
     * change in between (pre-ready conflicts, CI rework, conflicts during checks or at the merge answer, human feedback),
     * so each pass sizes the head it is about to ask about, and a docs-only merge only merges that exact head.
     * Its presence also turns on the post-merge sync.
     */
    docsFastPath?: {
      docsOnly: boolean;
      reviewAgain: (pass: number, size: ReviewSize) => ReturnType<typeof reviewRounds>;
    };
  },
) =>
  Effect.gen(function* () {
    const number = prNumber(pr.url);
    const ref = { project: PROJECT, url: pr.url };
    let merged: Merged | undefined;
    let docsOnly = review.docsFastPath?.docsOnly ?? false;
    let note = review.note;
    let passed = review.passed;
    /**
     * v14+: the last rating and what it was given for: v14's patch id (`diff`, "" when unread, which never matches),
     * v15's commits (`base` and `head`, "" when unread, which `pr-edits.ts` never finds the same).
     */
    let rated: { diff: string; base: string; head: string; level: RiskLevel } | undefined;
    /** v16: the human answered merge on the last pass, and a conflict fix sent the run round again. */
    let answeredMerge = false;

    for (let pass = 1; merged === undefined; pass++) {
      let standing = yield* pullRequests.wait(`await-checks-${pass}`, ref, { until: "checks", timeout: "3 hours" });
      if (Option.isNone(standing) || standing.value.state !== "open") return yield* stop("PR no longer open");

      // A red check goes back to rework before anyone is asked to merge.
      for (let attempt = 1; standing.value.checks === "failing" && attempt <= CHECK_FIX_ATTEMPTS; attempt++) {
        const failing = yield* step(
          `list-failing-${pass}-${attempt}`,
          { returns: Schema.String },
          // `gh pr checks` exits non-zero while a check fails, so `|| true` keeps its output.
          run("sh", [
            "-c",
            `gh pr checks '${pr.url}' --json name,bucket,link --jq '.[] | select(.bucket == "fail") | .name + ": " + .link' || true`,
          ]),
        );
        const fixSpec = yield* step(
          `load-check-fix-${pass}-${attempt}`,
          { returns: AgentSpec },
          loadAgent("rework", {
            prUrl: pr.url,
            round: `CI ${pass}.${attempt}`,
            findings: `- These CI checks fail. Read their logs (\`gh run view <run-id> --log-failed\`), find the cause and fix it:\n${failing || "  (run `gh pr checks` to list them)"}`,
          }),
        );
        const fix = yield* placed(review)(agent(`check-fix-${pass}-${attempt}`, { ...agentOptions(fixSpec), returns: reworkResult }));
        if (fix.value.outcome === "disputed") {
          yield* step(
            `escalate-check-dispute-${pass}`,
            { returns: Schema.String },
            run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
          );
          return yield* stop("rework disputed a failing check");
        }
        standing = yield* pullRequests.wait(`recheck-${pass}-${attempt}`, ref, { until: "checks", timeout: "3 hours" });
        if (Option.isNone(standing) || standing.value.state !== "open") return yield* stop("PR no longer open");
      }

      if (standing.value.checks === "failing") {
        yield* step(
          `escalate-red-checks-${pass}`,
          { returns: Schema.String },
          run("gh", ["pr", "edit", pr.url, "--add-label", "ready-for-human"]),
        );
        return yield* stop("checks still failing after the CI fixes");
      }

      // The head this pass asks about: still docs only, or reviewed like any other PR before anyone is asked.
      let docsHead = "";
      if (docsOnly && review.docsFastPath) {
        const now: ReviewSize = JSON.parse(
          yield* step(`docs-size-${pass}`, { returns: Schema.String }, script("review-size.ts", [String(number)])),
        );
        if (now.docsOnly === true && now.head) {
          docsHead = now.head;
        } else {
          docsOnly = false;
          const reviewed = yield* review.docsFastPath.reviewAgain(pass, now);
          note = reviewed.note === "" ? `reviewed after the head stopped being docs only (${now.reason})` : reviewed.note;
          passed = reviewed.passed;
          // Review may have pushed: fresh checks, then the risk agent on the reviewed head.
          continue;
        }
      }

      // Main may have moved while checks ran (parallel tickets): resolve, then go round again for fresh checks. v14 does
      // it before the risk agent, so a head about to change is never rated.
      const resolveFirst = review.rateOnce === true && review.resolveConflicts;
      if (resolveFirst && (yield* resolveConflicts(pr, `pass-${pass}`, review))) continue;

      const checklist = JSON.parse(
        yield* step(`checklist-${pass}`, { returns: Schema.String }, script("risk-checklist.ts", [String(number)])),
      );
      let diff = "";
      let edits = { base: "", head: "", same: false };
      if (review.rateByEdits === true && !docsOnly) {
        const since = rated?.head ? [rated.base, rated.head] : [];
        edits = JSON.parse(yield* step(`pr-edits-${pass}`, { returns: Schema.String }, script("pr-edits.ts", [String(number), ...since])));
      } else if (review.rateOnce === true && !docsOnly) {
        diff = (yield* step(
          `diff-id-${pass}`,
          { returns: Schema.String },
          run("sh", ["-c", `gh pr diff '${pr.url}' 2>/dev/null | git patch-id --stable | cut -c1-40`]),
        )).trim();
      }
      let level: RiskLevel;
      if (docsOnly) {
        // A docs-only head gets no risk agent: its risk is "unrated", which never auto-merges and never reads as low.
        level = "unrated";
      } else if (rated !== undefined && (edits.same || (diff !== "" && rated.diff === diff))) {
        level = rated.level;
      } else {
        const risk = yield* placed(review)(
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
        rated = { diff, base: edits.base, head: edits.head, level };
      }

      if (!resolveFirst && review.resolveConflicts && (yield* resolveConflicts(pr, `pass-${pass}`, review))) continue;

      const autoMerge = config.autoMerge.enabled && passed && checklist.eligible && level === "low" && standing.value.checks === "passing";
      if (autoMerge) {
        yield* step(`auto-merge-${pass}`, { returns: Schema.Void }, pullRequests.act(ref, "merge", { mergeMethod: "squash" }));
        merged = { merged: "auto", risk: level };
        break;
      }

      // v16: the human's merge answer stands for edits that are still the ones rated, on green checks.
      const kept = review.keepMergeAnswer === true && answeredMerge && edits.same && standing.value.checks === "passing";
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
        if (review.resolveConflicts && (yield* resolveConflicts(pr, `merge-${pass}`, review))) {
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
      const rework = yield* placed(review)(agent(`feedback-rework-${pass}`, { ...agentOptions(feedbackSpec), returns: reworkResult }));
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
    if (review.docsFastPath) yield* step("sync-and-deploy", { returns: Schema.String }, SYNC_AND_DEPLOY());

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

// `concurrency: null` (v13+, rereview v12+) leaves the run without one: its agents take places in the pool instead.
const reviewWorkflow = (version: number, features: ReviewFeatures, triggered: boolean, concurrency: number | null = 3) =>
  workflow(
    "tt-review",
    {
      version,
      payload: PullRequest,
      triggers: triggered ? [pullRequests.opened({ project: PROJECT })] : [],
      asks: { merge: "Merge decision", escalation: "Review escalation" },
      ...(concurrency === null ? {} : { concurrency }),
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
const rereviewWorkflow = (version: number, features: ReviewFeatures, concurrency: number | null = 3) =>
  workflow(
    "tt-rereview",
    {
      version,
      payload: Schema.Struct({ url: Schema.String, title: Schema.String }),
      asks: { merge: "Merge decision", escalation: "Review escalation" },
      ...(concurrency === null ? {} : { concurrency }),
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

// Older versions stay registered until their runs finish (T3 refuses to drop a version with unfinished runs);
// delete them once `t3 workflow list` shows none of theirs still open.
const REVIEW_V2: ReviewFeatures = {
  bodyCheck: false,
  mergeLoop: false,
  escalationQuestions: false,
  verifyRounds: false,
  lightReview: false,
  draftUntilReviewed: false,
  pauseGate: false,
  draftAtStart: false,
  convertToDraft: false,
  resolveConflicts: false,
  laterRoundsModel: false,
  docsFastPath: false,
  reworkInventory: false,
  acceptDispute: false,
};
const REVIEW_V3: ReviewFeatures = {
  bodyCheck: true,
  mergeLoop: true,
  escalationQuestions: false,
  verifyRounds: false,
  lightReview: false,
  draftUntilReviewed: false,
  pauseGate: false,
  draftAtStart: false,
  convertToDraft: false,
  resolveConflicts: false,
  laterRoundsModel: false,
  docsFastPath: false,
  reworkInventory: false,
  acceptDispute: false,
};
const REVIEW_V4: ReviewFeatures = {
  bodyCheck: true,
  mergeLoop: true,
  escalationQuestions: true,
  verifyRounds: true,
  lightReview: true,
  draftUntilReviewed: true,
  pauseGate: false,
  draftAtStart: false,
  convertToDraft: false,
  resolveConflicts: false,
  laterRoundsModel: false,
  docsFastPath: false,
  reworkInventory: false,
  acceptDispute: false,
};
const REVIEW_V5: ReviewFeatures = { ...REVIEW_V4, pauseGate: true, convertToDraft: false, resolveConflicts: false };
const REVIEW_V6: ReviewFeatures = { ...REVIEW_V5, draftAtStart: true };
const REVIEW_V7: ReviewFeatures = { ...REVIEW_V5, convertToDraft: true, resolveConflicts: true };
const REVIEW_V8: ReviewFeatures = { ...REVIEW_V7, laterRoundsModel: true };
const REVIEW_V9: ReviewFeatures = { ...REVIEW_V8, docsFastPath: true };
const REVIEW_V10: ReviewFeatures = { ...REVIEW_V9, reworkInventory: true };
const REVIEW_V12: ReviewFeatures = { ...REVIEW_V10, acceptDispute: true };
const REVIEW_V13: ReviewFeatures = { ...REVIEW_V12, agentPlaces: true };
const REVIEW_V14: ReviewFeatures = { ...REVIEW_V13, rateOnce: true };
const REVIEW_V15: ReviewFeatures = { ...REVIEW_V14, rateByEdits: true };
const REVIEW_V16: ReviewFeatures = { ...REVIEW_V15, keepMergeAnswer: true };
reviewWorkflow(2, REVIEW_V2, false);
reviewWorkflow(3, REVIEW_V3, false);
reviewWorkflow(4, REVIEW_V4, false);
reviewWorkflow(5, REVIEW_V5, false);
reviewWorkflow(6, REVIEW_V6, false);
reviewWorkflow(7, REVIEW_V7, false);
reviewWorkflow(8, REVIEW_V8, false);
reviewWorkflow(9, REVIEW_V9, false);
// v11 (rereview v10) runs two reviews at a time instead of three: the host and the Claude subscription could not keep
// up with three reviews beside the implementer. Same features as v10.
reviewWorkflow(10, REVIEW_V10, false);
reviewWorkflow(11, REVIEW_V10, false, 2);
reviewWorkflow(12, REVIEW_V12, false, 2);
reviewWorkflow(13, REVIEW_V13, false, null);
reviewWorkflow(14, REVIEW_V14, false, null);
reviewWorkflow(15, REVIEW_V15, false, null);
reviewWorkflow(16, REVIEW_V16, true, null);
rereviewWorkflow(1, REVIEW_V2);
rereviewWorkflow(2, REVIEW_V3);
rereviewWorkflow(3, REVIEW_V4);
rereviewWorkflow(4, REVIEW_V5);
rereviewWorkflow(5, REVIEW_V6);
rereviewWorkflow(6, REVIEW_V7);
rereviewWorkflow(7, REVIEW_V8);
rereviewWorkflow(8, REVIEW_V9);
rereviewWorkflow(9, REVIEW_V10);
rereviewWorkflow(10, REVIEW_V10, 2);
rereviewWorkflow(11, REVIEW_V12, 2);
rereviewWorkflow(12, REVIEW_V13, null);
rereviewWorkflow(13, REVIEW_V14, null);
rereviewWorkflow(14, REVIEW_V15, null);
rereviewWorkflow(15, REVIEW_V16, null);

// ---------- Nightly: sync, budget, sampled scoring, gated retro ----------

const ScorerLabel = Schema.Literals(["excellent", "good", "needs-work", "poor"]);
const Score = Schema.Struct({ prUrl: Schema.String, codeQuality: ScorerLabel, efficiency: ScorerLabel, reasons: Schema.String });

const nightlyWorkflow = (
  version: number,
  features: { pruneWorktrees: boolean; pauseGate: boolean; deployScript?: boolean },
  triggered: boolean,
) =>
  workflow(
    "tt-nightly",
    { version, payload: Tick, triggers: triggered ? [daily("03:30")] : [] },
    Effect.fn(function* (tick) {
      const day = tick.scheduledAt.slice(0, 10);
      yield* title(`Factory nightly ${day}`);
      yield* tags(["factory", "nightly"]);
      if (features.pauseGate && (yield* step("paused", { returns: Schema.Boolean }, readPaused))) return yield* stop("factory paused");

      if (features.deployScript) {
        yield* step("sync-and-deploy", { returns: Schema.String }, SYNC_AND_DEPLOY());
      } else {
        yield* step(
          "sync-main",
          { returns: Schema.String },
          run("sh", [
            "-c",
            // T3 watches ~/.t3/workflows/, not the symlink's target: re-link so merged factory changes reload.
            'if test -z "$(git status --porcelain)" && test "$(git branch --show-current)" = main; then if git pull --ff-only; then ln -sfn "$PWD/factory/workflows/trainingtracker-factory.ts" "$HOME/.t3/workflows/trainingtracker-factory.ts"; else echo "sync failed: git pull --ff-only, not relinking"; fi; else echo "skipped: root checkout busy"; fi',
          ]),
        );
      }

      if (features.pruneWorktrees) {
        yield* step("prune-worktrees", { returns: Schema.String }, script("prune-worktrees.ts"));
      }

      const budget = JSON.parse(yield* step("budget", { returns: Schema.String }, script("actions-budget.ts")));
      if (budget.warn) {
        yield* step(
          "budget-issue",
          { returns: Schema.String },
          run("sh", [
            "-c",
            `gh issue list --state open --search "Actions storage near limit in:title" --json number --jq length | grep -qx 0 && gh issue create --title "Actions storage near limit" --label ready-for-human --body '${JSON.stringify(budget.usage).replace(/'/g, "")}' || echo exists`,
          ]),
        );
      }

      const paused = yield* step(
        "paused-runs",
        { returns: Schema.Number },
        runs({ status: "paused" }).pipe(Effect.map((list) => list.length)),
      );
      const metrics = JSON.parse(yield* step("metrics", { returns: Schema.String }, script("metrics.ts", [String(paused)])));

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

nightlyWorkflow(2, { pruneWorktrees: false, pauseGate: false }, false);
nightlyWorkflow(3, { pruneWorktrees: true, pauseGate: false }, false);
nightlyWorkflow(4, { pruneWorktrees: true, pauseGate: true }, false);
nightlyWorkflow(5, { pruneWorktrees: true, pauseGate: true, deployScript: true }, true);
