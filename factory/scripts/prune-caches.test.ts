import { describe, expect, test } from "bun:test";
import { type CacheEntry, planDeletions } from "../../scripts/ci/prune-caches";

let id = 0;
const entry = (key: string, ref: string, createdAt: string): CacheEntry => ({ id: ++id, key, ref, createdAt });
const MAIN = "refs/heads/main";
const deleted = (caches: CacheEntry[], open: number[] = []) =>
  planDeletions(caches, new Set(open)).map((d) => `${d.key} ${d.ref} ${d.reason}`);

describe("planDeletions", () => {
  test("each family keeps only its newest entry on main", () => {
    const caches = [
      entry("bun-Linux-old", MAIN, "2026-12-01T00:00:00Z"),
      entry("bun-Linux-new", MAIN, "2026-12-05T00:00:00Z"),
      entry("gradle-v2-a", MAIN, "2026-12-02T00:00:00Z"),
      entry("journey-apk-v1-a-m", MAIN, "2026-12-02T00:00:00Z"),
      entry("journey-apk-v1-b-m", MAIN, "2026-12-03T00:00:00Z"),
      entry("avd-api34-x86_64", MAIN, "2026-11-01T00:00:00Z"),
    ];
    expect(deleted(caches)).toEqual([
      "journey-apk-v1-a-m refs/heads/main superseded by a newer entry",
      "bun-Linux-old refs/heads/main superseded by a newer entry",
    ]);
  });

  test("a closed PR's entries all go; an open PR keeps its newest per family", () => {
    const caches = [
      entry("journey-apk-v1-x-m", "refs/pull/7/merge", "2026-12-05T00:00:00Z"),
      entry("journey-apk-v1-y-m", "refs/pull/8/merge", "2026-12-04T00:00:00Z"),
      entry("journey-apk-v1-z-m", "refs/pull/8/merge", "2026-12-05T00:00:00Z"),
    ];
    expect(deleted(caches, [8])).toEqual([
      "journey-apk-v1-x-m refs/pull/7/merge PR #7 is closed",
      "journey-apk-v1-y-m refs/pull/8/merge superseded by a newer entry",
    ]);
  });

  test("keys no workflow writes any more are deleted", () => {
    const caches = [
      entry("gradle-home-v1|Linux-X64|journey[03ab]-c302", MAIN, "2026-12-05T00:00:00Z"),
      entry("gradle-dependencies-v1-bb48", MAIN, "2026-12-05T00:00:00Z"),
      entry("bun-bt+R5Jfb45wKToWjz8t3UoJqeBk=", MAIN, "2026-12-05T00:00:00Z"),
    ];
    expect(deleted(caches).every((d) => d.endsWith("no current workflow writes this key"))).toBe(true);
    expect(deleted(caches)).toHaveLength(3);
  });

  test("main's entries are never deleted because a PR has a newer one", () => {
    const caches = [entry("bun-Linux-a", MAIN, "2026-12-01T00:00:00Z"), entry("bun-Linux-b", "refs/pull/9/merge", "2026-12-05T00:00:00Z")];
    expect(deleted(caches, [9])).toEqual([]);
  });
});
