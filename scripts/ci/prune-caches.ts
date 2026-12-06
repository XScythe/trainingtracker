// Deletes GitHub Actions caches that nothing will read again.
// Usage: bun scripts/ci/prune-caches.ts [--dry-run] [--active <ref>=<key>,<key>...]...
// A cache entry is immutable: a changed input (bun.lock, the native fingerprint) writes a new key beside the old one,
// and GitHub only evicts by age or once the repo passes 10 GB. The newest-created entry is not necessarily the one a
// ref uses: a revert brings an older key back, and an older main run can finish after a newer one. So a family's older
// entries on a ref go only when the caller names that ref's active exact key (what its current revision computes):
// that key and the newest entry stay, the rest go. A ref with no known active key for a family keeps all of them.
// Keys from no current family (left by older workflows) go, and a PR's entries go once the PR is closed.
import { spawnSync } from "node:child_process";

export type CacheEntry = {
  id: number;
  key: string;
  ref: string;
  createdAt: string;
};
export type Deletion = CacheEntry & { reason: string };

/** The key families the workflows write today. */
const FAMILIES: readonly RegExp[] = [/^bun-Linux-/, /^gradle-v3-/, /^journey-apk-v1-/, /^metro-v1-/, /^avd-api34-x86_64$/];

const prNumber = (ref: string): number | null => {
  const match = /^refs\/pull\/(\d+)\/merge$/.exec(ref);
  return match ? Number(match[1]) : null;
};

/** `--active <ref>=<key>,<key>` arguments, by ref. */
export function parseActive(argv: readonly string[]): Map<string, string[]> {
  const active = new Map<string, string[]>();
  for (const [i, arg] of argv.entries()) {
    if (arg !== "--active") continue;
    const match = /^(refs\/[^=]+)=(.*)$/.exec(argv[i + 1] ?? "");
    if (!match) throw new Error(`--active expects <ref>=<key>,<key>..., got ${JSON.stringify(argv[i + 1])}`);
    const [, ref, keys] = match as unknown as [string, string, string];
    active.set(ref, [...(active.get(ref) ?? []), ...keys.split(",").filter(Boolean)]);
  }
  return active;
}

export function planDeletions(
  caches: readonly CacheEntry[],
  openPrs: ReadonlySet<number>,
  active: ReadonlyMap<string, readonly string[]> = new Map(),
): Deletion[] {
  const deletions: Deletion[] = [];
  const newestFirst = [...caches].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const seen = new Set<string>();
  for (const entry of newestFirst) {
    const pr = prNumber(entry.ref);
    if (pr !== null && !openPrs.has(pr)) {
      deletions.push({ ...entry, reason: `PR #${pr} is closed` });
      continue;
    }
    const family = FAMILIES.find((f) => f.test(entry.key));
    if (!family) {
      deletions.push({
        ...entry,
        reason: "no current workflow writes this key",
      });
      continue;
    }
    const slot = `${entry.ref} ${family.source}`;
    const newest = !seen.has(slot);
    seen.add(slot);
    const activeKeys = (active.get(entry.ref) ?? []).filter((k) => family.test(k));
    if (newest || activeKeys.length === 0 || activeKeys.includes(entry.key)) continue;
    deletions.push({
      ...entry,
      reason: `superseded: ${entry.ref} uses ${activeKeys.join(", ")}`,
    });
  }
  return deletions;
}

const gh = (...args: string[]) => {
  const r = spawnSync("gh", args, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`gh ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout;
};

if (import.meta.main) {
  const dryRun = process.argv.includes("--dry-run");
  const active = parseActive(process.argv.slice(2));
  const caches = JSON.parse(gh("cache", "list", "--limit", "1000", "--json", "id,key,ref,createdAt")) as CacheEntry[];
  const open = JSON.parse(gh("pr", "list", "--state", "open", "--limit", "500", "--json", "number")) as { number: number }[];
  const deletions = planDeletions(caches, new Set(open.map((p) => p.number)), active);
  for (const d of deletions) {
    console.log(`${dryRun ? "would delete" : "delete"} ${d.key} (${d.ref}): ${d.reason}`);
    if (!dryRun) gh("cache", "delete", String(d.id));
  }
  console.log(`${deletions.length} of ${caches.length} caches ${dryRun ? "would be " : ""}deleted`);
}
