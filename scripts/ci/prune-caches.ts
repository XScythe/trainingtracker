// Deletes GitHub Actions caches that nothing will read again.
// Usage: bun scripts/ci/prune-caches.ts [--dry-run]
// A cache entry is immutable: a changed input (bun.lock, the native fingerprint) writes a new key beside the old one,
// and GitHub only evicts by age or once the repo passes 10 GB. So within each ref, every family keeps its newest entry;
// keys from no current family (left by older workflows) go; and a PR's entries go once the PR is closed.
import { spawnSync } from "node:child_process";

export type CacheEntry = { id: number; key: string; ref: string; createdAt: string };
export type Deletion = CacheEntry & { reason: string };

/** The key families the workflows write today; each ref needs only the newest entry of each. */
const FAMILIES: readonly RegExp[] = [/^bun-Linux-/, /^gradle-v2-/, /^journey-apk-v1-/, /^avd-api34-x86_64$/];

const prNumber = (ref: string): number | null => {
  const match = /^refs\/pull\/(\d+)\/merge$/.exec(ref);
  return match ? Number(match[1]) : null;
};

export function planDeletions(caches: readonly CacheEntry[], openPrs: ReadonlySet<number>): Deletion[] {
  const deletions: Deletion[] = [];
  const newestFirst = [...caches].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const kept = new Set<string>();
  for (const entry of newestFirst) {
    const pr = prNumber(entry.ref);
    if (pr !== null && !openPrs.has(pr)) {
      deletions.push({ ...entry, reason: `PR #${pr} is closed` });
      continue;
    }
    const family = FAMILIES.find((f) => f.test(entry.key));
    if (!family) {
      deletions.push({ ...entry, reason: "no current workflow writes this key" });
      continue;
    }
    const slot = `${entry.ref} ${family.source}`;
    if (kept.has(slot)) deletions.push({ ...entry, reason: "superseded by a newer entry" });
    else kept.add(slot);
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
  const caches = JSON.parse(gh("cache", "list", "--limit", "1000", "--json", "id,key,ref,createdAt")) as CacheEntry[];
  const open = JSON.parse(gh("pr", "list", "--state", "open", "--limit", "500", "--json", "number")) as { number: number }[];
  const deletions = planDeletions(caches, new Set(open.map((p) => p.number)));
  for (const d of deletions) {
    console.log(`${dryRun ? "would delete" : "delete"} ${d.key} (${d.ref}): ${d.reason}`);
    if (!dryRun) gh("cache", "delete", String(d.id));
  }
  console.log(`${deletions.length} of ${caches.length} caches ${dryRun ? "would be " : ""}deleted`);
}
