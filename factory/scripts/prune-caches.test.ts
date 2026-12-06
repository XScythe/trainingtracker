import { describe, expect, test } from "bun:test";
import { type CacheEntry, parseActive, planDeletions } from "../../scripts/ci/prune-caches";

let id = 0;
const entry = (key: string, ref: string, createdAt: string): CacheEntry => ({
  id: ++id,
  key,
  ref,
  createdAt,
});
const MAIN = "refs/heads/main";
const PR = "refs/pull/8/merge";
const deleted = (caches: CacheEntry[], open: number[] = [], active: Record<string, string[]> = {}) =>
  planDeletions(caches, new Set(open), new Map(Object.entries(active))).map((d) => `${d.key} ${d.ref} ${d.reason}`);

// One older and one newer key per family, as a revert (or an older main run finishing last) leaves them.
const families = [
  ["bun", "bun-Linux-aaa", "bun-Linux-bbb"],
  ["gradle", "gradle-v3-aaa", "gradle-v3-bbb"],
  ["apk", "journey-apk-v1-aaa-m", "journey-apk-v1-bbb-m"],
  ["metro", "metro-v1-aaa", "metro-v1-bbb"],
] as const;

describe("planDeletions", () => {
  test.each(families)("main keeps its active %s key when a newer one was created after it", (_family, older, newer) => {
    const caches = [entry(older, MAIN, "2026-12-01T00:00:00Z"), entry(newer, MAIN, "2026-12-05T00:00:00Z")];
    expect(deleted(caches, [], { [MAIN]: [older] })).toEqual([]);
  });

  test.each(families)("main drops %s keys that are neither active nor the newest", (_family, older, newer) => {
    const oldest = older.replace("aaa", "000");
    const caches = [
      entry(oldest, MAIN, "2026-11-01T00:00:00Z"),
      entry(older, MAIN, "2026-12-01T00:00:00Z"),
      entry(newer, MAIN, "2026-12-05T00:00:00Z"),
    ];
    expect(deleted(caches, [], { [MAIN]: [older] })).toEqual([`${oldest} ${MAIN} superseded: ${MAIN} uses ${older}`]);
  });

  test.each(families)("a ref whose active %s key is unknown keeps every entry", (_family, older, newer) => {
    for (const ref of [MAIN, PR, "refs/heads/feature"]) {
      const caches = [entry(older, ref, "2026-12-01T00:00:00Z"), entry(newer, ref, "2026-12-05T00:00:00Z")];
      expect(deleted(caches, [8])).toEqual([]);
    }
  });

  test("the AVD's fixed key is always its own active key", () => {
    const caches = [entry("avd-api34-x86_64", MAIN, "2026-11-01T00:00:00Z"), entry("avd-api34-x86_64", PR, "2026-11-02T00:00:00Z")];
    expect(deleted(caches, [8], { [MAIN]: ["avd-api34-x86_64"] })).toEqual([]);
    expect(deleted(caches, [8])).toEqual([]);
  });

  test("an open PR keeps every APK it wrote; a closed PR's entries all go", () => {
    const caches = [
      entry("journey-apk-v1-x-m", "refs/pull/7/merge", "2026-12-05T00:00:00Z"),
      entry("journey-apk-v1-y-m", PR, "2026-12-04T00:00:00Z"),
      entry("journey-apk-v1-z-m", PR, "2026-12-05T00:00:00Z"),
    ];
    expect(deleted(caches, [8], { [MAIN]: ["journey-apk-v1-q-m"] })).toEqual(["journey-apk-v1-x-m refs/pull/7/merge PR #7 is closed"]);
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
    const caches = [entry("bun-Linux-a", MAIN, "2026-12-01T00:00:00Z"), entry("bun-Linux-b", PR, "2026-12-05T00:00:00Z")];
    expect(deleted(caches, [8], { [MAIN]: ["bun-Linux-a"] })).toEqual([]);
  });

  test("an active key of one family does not protect or condemn another family", () => {
    const caches = [entry("gradle-v3-old", MAIN, "2026-12-01T00:00:00Z"), entry("gradle-v3-new", MAIN, "2026-12-05T00:00:00Z")];
    expect(deleted(caches, [], { [MAIN]: ["bun-Linux-a"] })).toEqual([]);
  });
});

describe("parseActive", () => {
  test("reads each --active ref=key,key argument and ignores empty keys", () => {
    const active = parseActive(["--dry-run", "--active", `${MAIN}=bun-Linux-a,gradle-v3-b,`, "--active", `${PR}=journey-apk-v1-c-m`]);
    expect(Object.fromEntries(active)).toEqual({
      [MAIN]: ["bun-Linux-a", "gradle-v3-b"],
      [PR]: ["journey-apk-v1-c-m"],
    });
  });
  test("a malformed --active argument is an error, not an empty protection list", () => {
    expect(() => parseActive(["--active", "bun-Linux-a"])).toThrow();
    expect(() => parseActive(["--active"])).toThrow();
  });
});
