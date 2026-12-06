import { describe, expect, test } from "bun:test";
import { hostState, isLiveFactoryThread, type ThreadRow } from "./host";

const meminfo = (availableKb: number, swapFreeKb: number) =>
  `MemTotal:       12240960 kB\nMemAvailable:   ${availableKb} kB\nSwapTotal:       4194300 kB\nSwapFree:       ${swapFreeKb} kB\n`;

describe("hostState", () => {
  test("a calm host is not overloaded, even with its swap nearly full of stale pages", () => {
    const state = hostState("4.60 9.66 16.92 3/298 1234", meminfo(5_500_000, 190_000), 6);
    expect(state).toEqual({ load1: 4.6, cores: 6, memAvailableMb: 5371, swapFreeMb: 186, overloaded: null });
  });
  test("load over twice the cores, or under 1 GB of RAM available, is overloaded", () => {
    expect(hostState("92.24 96.62 77.59 16/298 1", meminfo(3_975_164, 913_000), 6).overloaded).toBe("load 92.24 on 6 cores");
    expect(hostState("2.00 2 2 1/1 1", meminfo(900_000, 0), 6).overloaded).toBe("879 MB of RAM available");
  });
});

describe("isLiveFactoryThread", () => {
  const row = (over: Partial<ThreadRow>): ThreadRow => ({
    threadId: `workflow:${"0".repeat(64)}`,
    title: "tt-implement: implement",
    status: "running",
    createdAt: "2026-12-06T12:00:00Z",
    createdBy: "system",
    ...over,
  });
  test("a running or waiting agent thread of a factory workflow counts", () => {
    expect(isLiveFactoryThread(row({}))).toBe(true);
    expect(isLiveFactoryThread(row({ status: "waiting", title: "tt-review: rework-1" }))).toBe(true);
  });
  test("a person's thread, an ended thread and another workflow's thread do not", () => {
    expect(isLiveFactoryThread(row({ createdBy: "user", threadId: "20f03c48-b3f0-4000-ab95-9f153378a715" }))).toBe(false);
    expect(isLiveFactoryThread(row({ status: "interrupted" }))).toBe(false);
    expect(isLiveFactoryThread(row({ title: "other: step" }))).toBe(false);
  });
});
