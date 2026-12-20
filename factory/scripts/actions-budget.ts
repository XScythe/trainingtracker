// Watches the public repo's Actions cache: GitHub evicts the oldest caches past 10 GB a repo.
// Artifact storage is not watched: its 500 MB allowance applies only to private repos.
// Usage: bun factory/scripts/actions-budget.ts
import { gh, print, readConfig } from "./lib";

const { repo, budget } = readConfig();

const cacheBytes = gh<number | null>(["api", `repos/${repo}/actions/cache/usage`, "--jq", ".active_caches_size_in_bytes // 0"]) ?? 0;

const usage = [{ name: "cache storage", used: cacheBytes, limit: budget.cacheBytes }].map((item) => ({
  ...item,
  ratio: item.used / item.limit,
}));

print({ warn: usage.some((item) => item.ratio >= budget.warnAt), usage });
