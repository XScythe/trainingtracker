import { describe, expect, test } from "bun:test";
import { limitResetsAt, recentlyStopped } from "./usage-limit";

const at = (iso: string) => Date.parse(iso);

describe("limitResetsAt", () => {
  test("the 5-hour limit resets at its next wall-clock time in the named zone", () => {
    // 10:00 UTC is 11:00 in Berlin (CET, UTC+1); 1:50pm Berlin is 12:50 UTC the same day.
    expect(limitResetsAt("You've hit your 5-hour limit · resets 1:50pm (Europe/Berlin)", at("2026-12-06T10:00:00Z"))).toBe(
      at("2026-12-06T12:50:00Z"),
    );
  });
  test("a time already past today is tomorrow's", () => {
    expect(limitResetsAt("You've hit your 5-hour limit · resets 1am (Europe/Berlin)", at("2026-12-06T10:00:00Z"))).toBe(
      at("2026-12-07T00:00:00Z"),
    );
  });
  test("summer time is applied (CEST, UTC+2)", () => {
    expect(limitResetsAt("You've hit your 5-hour limit · resets 3pm (Europe/Berlin)", at("2026-07-01T08:00:00Z"))).toBe(
      at("2026-07-01T13:00:00Z"),
    );
  });
  test("the weekly limit names a date", () => {
    expect(limitResetsAt("You've hit your weekly limit · resets Dec 8, 5am (Europe/Berlin)", at("2026-12-06T10:00:00Z"))).toBe(
      at("2026-12-08T04:00:00Z"),
    );
  });
  test("a limit whose reset cannot be read waits an hour; an unknown zone too", () => {
    const now = at("2026-12-06T10:00:00Z");
    expect(limitResetsAt("You've hit your 5-hour limit", now)).toBe(now + 3_600_000);
    expect(limitResetsAt("You've hit your 5-hour limit · resets 1pm (Mars/Olympus)", now)).toBe(now + 3_600_000);
  });
  test("any other message is no limit", () => {
    expect(limitResetsAt("Branch already exists; check it.", at("2026-12-06T10:00:00Z"))).toBeNull();
  });
});

test("recentlyStopped reads only factory agent threads that ended in the last half hour", () => {
  const now = at("2026-12-06T10:00:00Z");
  const row = (over: object) => ({
    threadId: `workflow:${"0".repeat(64)}`,
    title: "tt-implement: implement",
    status: "failed",
    createdBy: "system",
    updatedAt: "2026-12-06T09:50:00Z",
    ...over,
  });
  const rows = [
    row({}),
    row({ status: "running" }),
    row({ updatedAt: "2026-12-06T09:00:00Z" }),
    row({ createdBy: "user", threadId: "20f03c48-b3f0-4000-ab95-9f153378a715" }),
  ];
  expect(recentlyStopped(rows, now)).toEqual(rows.slice(0, 1));
});
