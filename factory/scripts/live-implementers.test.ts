import { describe, expect, test } from "bun:test";
import { GRACE_MS, liveImplementers, liveRuns, orphanThreads, threadIdsIn, type ThreadRow } from "./live-implementers";

const id = (n: number) => `workflow:${String(n).padStart(64, "0")}`;
const now = Date.parse("2026-12-06T14:00:00Z");
const old = new Date(now - GRACE_MS - 60_000).toISOString();
const thread = (n: number, over: Partial<ThreadRow> = {}): ThreadRow => ({
  threadId: id(n),
  title: "tt-implement: implement",
  status: "running",
  createdAt: old,
  createdBy: "system",
  ...over,
});

describe("orphanThreads", () => {
  test("a live factory thread no live run owns is an orphan", () => {
    const threads = [thread(1), thread(2), thread(3, { title: "tt-review: rework-1" })];
    expect(orphanThreads(threads, new Set([id(2)]), now).map((t) => t.threadId)).toEqual([id(1), id(3)]);
  });

  test("a young thread is left alone: its run may not have journaled it yet", () => {
    expect(orphanThreads([thread(1, { createdAt: new Date(now - 60_000).toISOString() })], new Set(), now)).toEqual([]);
  });

  test("a person's thread, an ended thread and a non-factory workflow thread are never orphans", () => {
    const threads = [
      thread(1, { createdBy: "user" }),
      thread(2, { threadId: "20f03c48-b3f0-4000-ab95-9f153378a715" }),
      thread(3, { status: "interrupted" }),
      thread(4, { status: "failed" }),
      thread(5, { title: "other: step" }),
    ];
    expect(orphanThreads(threads, new Set(), now)).toEqual([]);
  });
});

describe("liveImplementers", () => {
  test("counts live implementer threads that are not orphans", () => {
    const threads = [thread(1), thread(2), thread(3, { title: "tt-review: rework-1" }), thread(4, { status: "completed" })];
    expect(liveImplementers(threads, threads.slice(0, 1))).toBe(1);
  });
});

describe("liveRuns", () => {
  test("paused and waiting factory runs still own their threads; ended ones do not", () => {
    const runs = ["running", "waiting", "paused", "completed", "stopped", "skipped", "cancelled"].map((status, i) => ({
      runId: String(i),
      workflow: "tt-implement",
      status,
    }));
    expect(liveRuns([...runs, { runId: "x", workflow: "other", status: "running" }]).map((r) => r.status)).toEqual([
      "running",
      "waiting",
      "paused",
    ]);
  });
});

test("threadIdsIn finds each workflow thread id a run mentions once", () => {
  expect(threadIdsIn(`{"threadId":"${id(1)}"},{"threadId":"${id(1)}"},{"threadId":"${id(2)}"}`)).toEqual([id(1), id(2)]);
});
