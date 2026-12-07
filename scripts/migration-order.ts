// Parallel branches that each add a migration pick the same next number: on 2026-12-06 #70 and #74 both added
// 0007_*, and only a merge conflict in the journal said so, after review. This compares the branch's drizzle journal
// with main's: every migration main has must be in the branch at the same index (main's history is never rewritten),
// and the branch's own migrations must come after main's last one.

type Journal = { entries: { idx: number; tag: string }[] };

/**
 * What is wrong with the branch's migration order against main's, or nothing. A branch that adds no migration of its
 * own passes even when main has moved on: it has nothing to renumber, and merging main brings main's.
 */
export function migrationOrderProblems(main: Journal, branch: Journal): string[] {
  const onMain = new Set(main.entries.map((e) => `${e.idx}:${e.tag}`));
  const own = branch.entries.filter((e) => !onMain.has(`${e.idx}:${e.tag}`));
  if (own.length === 0) return [];
  const problems: string[] = [];
  const byIdx = new Map(branch.entries.map((e) => [e.idx, e.tag]));
  for (const entry of main.entries) {
    const mine = byIdx.get(entry.idx);
    if (mine === entry.tag) continue;
    problems.push(
      mine === undefined
        ? `main has migration ${entry.tag} that this branch lacks`
        : `migration ${entry.idx} is ${entry.tag} on main but ${mine} here`,
    );
  }
  if (problems.length > 0)
    problems.push(
      `Merge origin/main, then recover this branch's own migrations (${own.map((e) => e.tag).join(", ")}) with ` +
        "`bun scripts/migration-recovery.ts plan`, `reset`, `bun run drizzle-kit generate`, `verify`: main's drizzle/ stays " +
        "whole (the numbered snapshot, journal and migrations.js are main's), and every statement of the branch's SQL " +
        "that Drizzle did not regenerate (a backfill, an index, a trigger) is carried forward and tried on a populated database.",
    );
  return problems;
}
