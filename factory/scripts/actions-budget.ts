// Watches the public repo's free-tier storage limits (minutes are free on public repos).
// Usage: bun factory/scripts/actions-budget.ts
import { gh, print, readConfig } from "./lib";

const { repo, budget } = readConfig();

const cacheBytes = gh<number | null>(["api", `repos/${repo}/actions/cache/usage`, "--jq", ".active_caches_size_in_bytes // 0"]) ?? 0;

const artifactBytes = Number(
  Bun.spawnSync([
    "sh",
    "-c",
    `gh api --paginate "repos/${repo}/actions/artifacts?per_page=100" --jq '.artifacts[] | select(.expired == false) | .size_in_bytes' | awk '{s+=$1} END {print s+0}'`,
  ])
    .stdout.toString()
    .trim() || 0,
);

const usage = [
  { name: "artifact storage", used: artifactBytes, limit: budget.artifactBytes },
  { name: "cache storage", used: cacheBytes, limit: budget.cacheBytes },
].map((item) => ({ ...item, ratio: item.used / item.limit }));

print({ warn: usage.some((item) => item.ratio >= budget.warnAt), usage });
