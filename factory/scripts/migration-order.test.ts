import { describe, expect, test } from "bun:test";
import { migrationOrderProblems } from "../../scripts/migration-order";

const journal = (...tags: string[]) => ({ entries: tags.map((tag, idx) => ({ idx, tag })) });
const main = journal("0000_a", "0001_b", "0002_session_plan_changes");

describe("migrationOrderProblems", () => {
  test("a branch with main's migrations and its own after them is fine", () => {
    expect(migrationOrderProblems(main, journal("0000_a", "0001_b", "0002_session_plan_changes", "0003_rest_timer"))).toEqual([]);
    expect(migrationOrderProblems(main, main)).toEqual([]);
  });

  test("two branches that took the same number: the one merged second must regenerate", () => {
    const problems = migrationOrderProblems(main, journal("0000_a", "0001_b", "0002_rest_timer"));
    expect(problems[0]).toBe("migration 2 is 0002_session_plan_changes on main but 0002_rest_timer here");
    expect(problems.at(-1)).toContain("bun scripts/migration-recovery.ts plan");
    expect(problems.at(-1)).toContain("carried forward");
    expect(problems.at(-1)).not.toContain("delete this branch");
  });

  test("a branch behind main that adds a migration of its own is told to merge main and regenerate it", () => {
    const problems = migrationOrderProblems(main, { entries: [...journal("0000_a", "0001_b").entries, { idx: 3, tag: "0003_x" }] });
    expect(problems[0]).toBe("main has migration 0002_session_plan_changes that this branch lacks");
    expect(problems.at(-1)).toContain("0003_x");
  });

  test("a branch behind main that adds no migration passes: it has nothing to renumber", () => {
    expect(migrationOrderProblems(main, journal("0000_a", "0001_b"))).toEqual([]);
  });
});
