import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type FakeThread, limitWorld, type LimitWorld, NOTICE, threadId } from "./limit-world";
import { endingNotice, limitResetsAt, recentlyStopped } from "./usage-limit";

setDefaultTimeout(60_000); // the script cases start processes, which a loaded host makes slow
const at = (iso: string) => Date.parse(iso);

describe("limitResetsAt anchors a reset to when the notice was observed", () => {
  // The recorder re-reads one notice every tick for as long as its thread is recent, so the reset is a function of the
  // notice and the moment it was observed, never of the tick's own clock; every form the reader knows is listed here.
  const observed = at("2026-12-06T10:00:00Z"); // 11:00 in Berlin (CET)
  const forms: { form: string; text: string; resetsAt: number }[] = [
    { form: "a time", text: NOTICE, resetsAt: at("2026-12-06T12:50:00Z") },
    {
      form: "a time with no minutes",
      text: "You've hit your 5-hour limit · resets 1pm (Europe/Berlin)",
      resetsAt: at("2026-12-06T12:00:00Z"),
    },
    {
      form: "a time already past today",
      text: "You've hit your 5-hour limit · resets 1am (Europe/Berlin)",
      resetsAt: at("2026-12-07T00:00:00Z"),
    },
    { form: "a date", text: "You've hit your weekly limit · resets Dec 8, 5am (Europe/Berlin)", resetsAt: at("2026-12-08T04:00:00Z") },
    {
      form: "a date with at",
      text: "You've hit your weekly limit · resets December 8 at 5am (Europe/Berlin)",
      resetsAt: at("2026-12-08T04:00:00Z"),
    },
    {
      form: "a date already past this year",
      text: "You've hit your weekly limit · resets Dec 1, 5am (Europe/Berlin)",
      resetsAt: at("2027-12-01T04:00:00Z"),
    },
    { form: "no reset time", text: "You've hit your 5-hour limit", resetsAt: observed + 3_600_000 },
    { form: "a reset time without a zone", text: "You've hit your 5-hour limit · resets 1pm", resetsAt: observed + 3_600_000 },
    { form: "an unknown zone", text: "You've hit your 5-hour limit · resets 1pm (Mars/Olympus)", resetsAt: observed + 3_600_000 },
    {
      form: "a date that does not exist",
      text: "You've hit your weekly limit · resets Feb 31, 5am (Europe/Berlin)",
      resetsAt: observed + 3_600_000,
    },
  ];
  test.each(forms)("$form", ({ text, resetsAt }) => {
    expect(limitResetsAt(text, observed)).toBe(resetsAt);
  });
  test("summer time is applied (CEST, UTC+2)", () => {
    expect(limitResetsAt("You've hit your 5-hour limit · resets 3pm (Europe/Berlin)", at("2026-07-01T08:00:00Z"))).toBe(
      at("2026-07-01T13:00:00Z"),
    );
  });
  test("a notice written during the minute it names means that reset, not the next day's or year's", () => {
    const during = at("2026-12-06T12:50:30Z");
    expect(limitResetsAt(NOTICE, during)).toBe(at("2026-12-06T12:50:00Z"));
    expect(limitResetsAt("You've hit your weekly limit · resets Dec 6, 1:50pm (Europe/Berlin)", during)).toBe(at("2026-12-06T12:50:00Z"));
    expect(limitResetsAt(NOTICE, at("2026-12-06T12:51:00Z"))).toBe(at("2026-12-07T12:50:00Z"));
  });
  test("midnight and noon are read as 12am and 12pm", () => {
    expect(limitResetsAt("You've hit your 5-hour limit · resets 12am (UTC)", at("2026-12-06T10:00:00Z"))).toBe(at("2026-12-07T00:00:00Z"));
    expect(limitResetsAt("You've hit your 5-hour limit · resets 12pm (UTC)", at("2026-12-06T10:00:00Z"))).toBe(at("2026-12-06T12:00:00Z"));
  });
});

describe("what counts as a notice", () => {
  const observed = at("2026-12-06T10:00:00Z");
  test("any other message is no limit", () => {
    expect(limitResetsAt("Branch already exists; check it.", observed)).toBeNull();
  });
  test.each([
    ["a quoted example in a reply", `The agent's last message was: "${NOTICE}" so dispatch waits.`],
    ["a notice followed by more text", `${NOTICE}\nI will continue once it resets.`],
    ["a notice after other text", `Done with step 2.\n${NOTICE}`],
    ["a code-quoted notice", `\`${NOTICE}\``],
    ["a markdown quote", `> ${NOTICE}`],
    ["a sentence about the limit", "We might hit your 5-hour limit soon, so I pushed early."],
    ["the notice's words in a test name", "test: you've hit your 5-hour limit and dispatch pauses"],
    ["a sentence that starts with a notice", `${NOTICE} is what the agent printed.`],
    ["a notice with a comment after the zone", `${NOTICE}, so dispatch waits`],
  ])("%s is not a notice", (_name, text) => {
    expect(limitResetsAt(text, observed)).toBeNull();
  });
});

const RUN = "run:b:1";
const fields = (over: object = {}) => ({
  threadId: threadId("b"),
  title: "tt-implement: implement",
  status: "failed",
  createdBy: "system",
  providerInstanceId: "claudeAgent",
  updatedAt: "2026-12-06T10:00:00Z",
  latestRunId: RUN,
  ...over,
});
const shownFor = (over: object = {}, text = NOTICE, error: string | null = "Claude API rate limit reached. Try again later.") => ({
  thread: fields(over),
  error,
  messages: [
    { role: "system", runId: RUN, text: "You are the implementer agent..." },
    { role: "assistant", runId: RUN, text: "Working on step 2." },
    { role: "assistant", runId: RUN, text },
  ],
});

describe("endingNotice: only a provider's own diagnostic ends a thread as a limit", () => {
  test("a failed Claude factory thread whose final message is the notice", () => {
    expect(endingNotice(shownFor())).toEqual({ threadId: threadId("b"), runId: RUN, text: NOTICE });
  });
  test.each(["completed", "cancelled", "idle", "interrupted", "running", "waiting", "queued"])(
    "a %s thread is not ended by a limit, whatever its last message says",
    (status) => {
      expect(endingNotice(shownFor({ status }))).toBeNull();
    },
  );
  test("another provider's thread is unrelated, even with the same words", () => {
    expect(endingNotice(shownFor({ providerInstanceId: "opencode" }))).toBeNull();
    expect(endingNotice(shownFor({ providerInstanceId: "codex" }))).toBeNull();
  });
  test("a person's thread and a non-factory thread are unrelated", () => {
    expect(endingNotice(shownFor({ createdBy: "user", threadId: "20f03c48-b3f0-4000-ab95-9f153378a715" }))).toBeNull();
    expect(endingNotice(shownFor({ title: "Android Weight Training Tracker App" }))).toBeNull();
  });
  test("a failure that is not a rate limit is not one, even when the agent's last words are a notice", () => {
    expect(endingNotice(shownFor({}, NOTICE, "Claude Code process terminated by signal SIGKILL."))).toBeNull();
    expect(endingNotice(shownFor({}, NOTICE, "Claude sent nothing for 10 minutes."))).toBeNull();
    expect(endingNotice(shownFor({}, NOTICE, null))).toBeNull();
  });
  test("a notice that is not the final message of the latest run is not what ended the thread", () => {
    const resumed = shownFor();
    resumed.messages.push({ role: "assistant", runId: RUN, text: "Resumed and carried on." });
    expect(endingNotice(resumed)).toBeNull();
    const told = shownFor();
    told.messages.push({ role: "user", runId: "run:b:2", text: "A background task finished." });
    expect(endingNotice(told)).toBeNull();
    expect(endingNotice(shownFor({ latestRunId: "run:b:2" }))).toBeNull();
  });
  test("a thread with no messages or no detail is no limit", () => {
    expect(endingNotice({ thread: fields(), error: "Claude API rate limit reached.", messages: [] })).toBeNull();
    expect(endingNotice({})).toBeNull();
  });
});

test("recentlyStopped reads only failed factory agent threads from the last half hour", () => {
  const now = at("2026-12-06T10:00:00Z");
  const row = (over: object) => fields({ updatedAt: "2026-12-06T09:50:00Z", ...over });
  const rows = [
    row({}),
    row({ status: "running" }),
    row({ status: "completed" }),
    row({ status: "cancelled" }),
    row({ status: "idle" }),
    row({ updatedAt: "2026-12-06T09:00:00Z" }),
    row({ createdBy: "user", threadId: "20f03c48-b3f0-4000-ab95-9f153378a715" }),
    row({ providerInstanceId: "opencode" }),
  ];
  expect(recentlyStopped(rows, now)).toEqual(rows.slice(0, 1));
});

describe("recentlyStopped reads back to the last settled scan", () => {
  const now = at("2026-12-20T10:00:00Z");
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  const stoppedAt = (ago: number) => [fields({ updatedAt: new Date(now - ago).toISOString() })];
  const read = (ago: number, since?: number) => recentlyStopped(stoppedAt(ago), now, since).length === 1;

  test("a failure at the very moment that scan began is read, one before it is not", () => {
    expect(read(3 * HOUR, now - 3 * HOUR)).toBe(true);
    expect(read(3 * HOUR + 1, now - 3 * HOUR)).toBe(false);
  });
  test("never less than the last half hour, whatever --since says", () => {
    for (const since of [now - MINUTE, now, now + HOUR]) expect(read(30 * MINUTE, since)).toBe(true);
  });
  test("never more than eight days: the longest limit is a week, so an older one has reset", () => {
    expect(read(8 * 24 * HOUR, 0)).toBe(true);
    expect(read(8 * 24 * HOUR + 1, 0)).toBe(false);
  });
});

// The script itself, as its own process against a synthetic T3 (limit-world.ts): what it prints and what it stores.
describe("usage-limit.ts", () => {
  let world: LimitWorld;
  beforeEach(() => {
    world = limitWorld();
  });
  afterEach(() => world.dispose());

  const failedAt = at("2026-12-06T12:34:00Z"); // 13:34 in Berlin; NOTICE resets at 12:50Z
  const resetsAt = at("2026-12-06T12:50:00Z");
  const now = at("2026-12-06T12:40:00Z");

  test("records the instant the notice names", () => {
    world.thread({ id: "b", at: failedAt });
    expect(world.record(now, "--record").until).toBe(resetsAt);
    expect(world.stored()).toBe(resetsAt);
  });
  test("a thread T3 updated after the reset it announced is still dated by its notice (seen on 2026-12-06)", () => {
    world.thread({ id: "b", at: failedAt, updatedAt: at("2026-12-06T13:06:00Z") });
    expect(world.record(at("2026-12-06T13:07:00Z"), "--record").until).toBeNull();
    expect(world.sets()).toEqual([]);
  });
  test("the notice that ended the latest run counts, with its own time, not an earlier run's", () => {
    world.thread({
      id: "b",
      at: failedAt,
      messages: [
        { role: "assistant", text: NOTICE, at: at("2026-12-05T12:34:00Z"), run: 1 },
        { role: "assistant", text: NOTICE, at: failedAt, run: 2 },
      ],
    });
    expect(world.record(now, "--record").until).toBe(resetsAt);
  });
  test("without --record nothing is stored", () => {
    world.thread({ id: "b", at: failedAt });
    expect(world.record(now).until).toBe(resetsAt);
    expect(world.sets()).toEqual([]);
  });
  test("a recorded limit is never lowered by an earlier one, and is raised by a later one", () => {
    world.thread({ id: "b", at: failedAt });
    world.store(resetsAt + 3_600_000);
    expect(world.record(now, "--record").until).toBe(resetsAt);
    expect(world.sets()).toEqual([]);
    world.store(resetsAt - 3_600_000);
    world.record(now, "--record");
    expect(world.stored()).toBe(resetsAt);
  });
  test("a database that cannot date the notice records nothing and says why", () => {
    world.thread({ id: "b", at: failedAt });
    world.loseDatabase();
    const result = world.record(now, "--record");
    expect(result.until).toBeNull();
    expect(result.err).toContain("cannot read");
    expect(world.sets()).toEqual([]);
  });

  const unrelated: [string, Partial<FakeThread>][] = [
    ["a completed thread ending in a notice", { status: "completed", error: null }],
    ["a cancelled thread", { status: "cancelled" }],
    ["an idle thread", { status: "idle", error: null }],
    ["a failed reply quoting a notice", { text: `Example: "${NOTICE}"` }],
    ["a completed reply quoting a notice", { status: "completed", error: null, text: `The message was ${NOTICE}.` }],
    ["a cancelled reply quoting a notice", { status: "cancelled", text: `> ${NOTICE}` }],
    ["an idle reply quoting a notice", { status: "idle", error: null, text: `\`${NOTICE}\`` }],
    ["a failure with another cause", { error: "Claude Code process terminated by signal SIGKILL." }],
    ["another provider's thread", { provider: "opencode", error: "Free usage limit reached." }],
    ["a non-Claude reviewer", { provider: "codex", title: "tt-review: review-1" }],
    ["a person's thread", { createdBy: "user" }],
  ];
  test.each(unrelated)("%s pauses nothing, scanned or named", (_name, over) => {
    const id = world.thread({ id: "b", at: failedAt, ...over });
    expect(world.record(now, "--record").until).toBeNull();
    expect(world.record(now, "--record", "--thread", id).until).toBeNull();
    expect(world.sets()).toEqual([]);
  });

  test.each(["tt-implement: implement", "tt-review: rework-1", "tt-review: review-1", "tt-review: check-fix-3-1"])(
    "a genuine limit on %s pauses the factory",
    (title) => {
      world.thread({ id: "b", at: failedAt, title });
      expect(world.record(now, "--record").until).toBe(resetsAt);
    },
  );
  test("--thread reads that thread's own notice only: another thread's limit does not become this attempt's", () => {
    const limited = world.thread({ id: "b", at: failedAt });
    const killed = world.thread({ id: "c", at: failedAt, text: "My pkill matched its own shell.", error: "terminated by signal SIGKILL." });
    expect(world.record(now, "--record", "--thread", killed).until).toBeNull();
    expect(world.sets()).toEqual([]);
    expect(world.record(now, "--record", "--thread", limited).until).toBe(resetsAt);
  });
  test("a scan that read everything is settled, with or without a limit", () => {
    expect(world.record(now, "--record").settled).toBe(true);
    const id = world.thread({ id: "b", at: failedAt });
    expect(world.record(now, "--record").settled).toBe(true);
    expect(world.record(now, "--record", "--thread", id).settled).toBe(true);
    world.thread({ id: "c", at: failedAt, error: "terminated by signal SIGKILL." });
    expect(world.record(now, "--record").settled).toBe(true);
  });
  test.each(["thread list", "thread show", "workflow store set"] as const)("a scan while `t3 %s` fails is not settled", (command) => {
    world.thread({ id: "b", at: failedAt });
    world.breaks(command);
    expect(world.record(now, "--record").settled).toBe(false);
  });
  test("a scan that cannot date a notice is not settled", () => {
    world.thread({ id: "b", at: failedAt });
    world.loseDatabase();
    expect(world.record(now, "--record").settled).toBe(false);
  });
  test("--since reads a failure older than half an hour", () => {
    world.thread({ id: "b", at: failedAt });
    const later = failedAt + 10 * 60_000 + 35 * 60_000;
    world.thread({ id: "c", at: failedAt, text: "You've hit your weekly limit · resets Dec 8, 5am (Europe/Berlin)" });
    expect(world.record(later).until).toBeNull();
    expect(world.record(later, "--since", String(failedAt)).until).toBe(at("2026-12-08T04:00:00Z"));
  });
  test("--thread on a thread T3 cannot show is no limit", () => {
    expect(world.record(now, "--record", "--thread", threadId("e")).until).toBeNull();
    expect(world.record(now, "--record", "--thread").until).toBeNull();
    expect(world.record(now, "--record", "--thread", threadId("e")).settled).toBe(false);
  });
  test("the longest of several genuine limits is recorded", () => {
    world.thread({ id: "b", at: failedAt });
    world.thread({ id: "c", at: failedAt, text: "You've hit your weekly limit · resets Dec 8, 5am (Europe/Berlin)" });
    expect(world.record(now, "--record").until).toBe(at("2026-12-08T04:00:00Z"));
    expect(world.sets()).toEqual([at("2026-12-08T04:00:00Z")]);
  });
});
