import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readPlan, recoveryPlan, reset, uncarriedStatements, verify } from "../../scripts/migration-recovery";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const sh = (cwd: string, ...args: string[]) => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
};
const write = (cwd: string, files: Record<string, string | null>) => {
  for (const [file, content] of Object.entries(files)) {
    if (content === null) fs.rmSync(path.join(cwd, file), { force: true });
    else {
      fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
      fs.writeFileSync(path.join(cwd, file), content);
    }
  }
  sh(cwd, "add", "-A");
  sh(cwd, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "x");
};
const read = (cwd: string, file: string) => fs.readFileSync(path.join(cwd, file), "utf8");
const BP = "\n--> statement-breakpoint\n";

// The motivating pair: both branches start from a repo whose last migration is 0000 and add the next one.
const CREATE_REST = "CREATE TABLE `rest_timers` (`id` text PRIMARY KEY NOT NULL);";
const BACKFILL_REST = "-- seed one row per Exercise\nINSERT INTO `rest_timers` (`id`) SELECT `id` FROM `exercises`;";
const ADD_STATUS = "ALTER TABLE `session_exercises` ADD `status` text DEFAULT 'active' NOT NULL;";
const BACKFILL_SLOT =
  "-- link a copy to its slot\nUPDATE `session_exercises` SET `exercise_slot_id` = NULL WHERE `prescription` IS NOT NULL;";

/** main (a branch that added 0001_session_plan_changes) and the branch under recovery (added 0001_rest_timer). */
const scenario = (branchExtra: Record<string, string | null> = {}) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "recovery-"));
  dirs.push(cwd);
  sh(cwd, "init", "-q", "-b", "main");
  write(cwd, {
    "drizzle/0000_a.sql": "CREATE TABLE `exercises` (`id` text PRIMARY KEY NOT NULL);",
    "drizzle/meta/0000_snapshot.json": '{"v":0}',
    "drizzle/meta/_journal.json": '{"entries":["0000_a"]}',
    "drizzle/migrations.js": "import m0000 from './0000_a.sql';",
    "src/other.ts": "export {};",
  });
  sh(cwd, "branch", "branch");
  write(cwd, {
    "drizzle/0001_session_plan_changes.sql": ADD_STATUS + BP + BACKFILL_SLOT,
    "drizzle/meta/0001_snapshot.json": '{"v":"main-1"}',
    "drizzle/meta/_journal.json": '{"entries":["0000_a","0001_session_plan_changes"]}',
    "drizzle/migrations.js": "import m0001 from './0001_session_plan_changes.sql';",
  });
  sh(cwd, "checkout", "-q", "branch");
  write(cwd, {
    "drizzle/0001_rest_timer.sql": CREATE_REST + BP + BACKFILL_REST,
    "drizzle/meta/0001_snapshot.json": '{"v":"branch-1"}',
    "drizzle/meta/_journal.json": '{"entries":["0000_a","0001_rest_timer"]}',
    "drizzle/migrations.js": "import m0001 from './0001_rest_timer.sql';",
    ...branchExtra,
  });
  return cwd;
};
const missing = (cwd: string, file: string) =>
  verify(cwd, "main")
    .filter((m) => m.path === file)
    .map((m) => m.statement);
const tree = (cwd: string) =>
  (fs.readdirSync(path.join(cwd, "drizzle"), { recursive: true }) as string[])
    .map(String)
    .filter((f) => fs.statSync(path.join(cwd, "drizzle", f)).isFile())
    .sort();

const carried = (old: string, now: string) => uncarriedStatements([{ path: "a.sql", sql: old }], [now]).length === 0;

describe("statement comparison", () => {
  test("comments, line breaks and spacing between tokens do not matter", () => {
    expect(carried("UPDATE t SET a=1 WHERE b = 2;", "-- why\n/* more */\nUPDATE t\n  SET a = 1\n  WHERE b=2;")).toBe(true);
  });
  test("whitespace inside a string literal or quoted identifier is data", () => {
    expect(carried("UPDATE t SET a = 'x  y';", "UPDATE t SET a = 'x y';")).toBe(false);
    expect(carried("UPDATE `a  b` SET c = 1;", "UPDATE `a b` SET c = 1;")).toBe(false);
  });
  test("a clause moved behind a line comment is lost, not carried", () => {
    expect(carried("DELETE FROM t -- stale\nWHERE a = 1;", "DELETE FROM t -- stale WHERE a = 1;")).toBe(false);
  });
  test("comment markers inside a string literal are not comments", () => {
    expect(carried("UPDATE t SET a = '--x';", "UPDATE t SET a = '';")).toBe(false);
    expect(carried("UPDATE t SET a = '/*x*/';", "UPDATE t SET a = '';")).toBe(false);
  });
  test("a statement the branch ran twice has to be carried twice", () => {
    const old = [{ path: "a.sql", sql: `X;${BP}Y;${BP}X;` }];
    expect(uncarriedStatements(old, [`X;${BP}Y;`])).toEqual([{ path: "a.sql", statement: "X;" }]);
  });
});

describe("recoveryPlan", () => {
  test("shared is what the branch changed and main also has; exclusive is what only the branch has", () => {
    const plan = recoveryPlan({
      mainTree: ["drizzle/0000_a.sql", "drizzle/migrations.js", "drizzle/meta/0001_snapshot.json"],
      branchTree: ["drizzle/0000_a.sql", "drizzle/migrations.js", "drizzle/meta/0001_snapshot.json", "drizzle/0001_x.sql"],
      branchChanged: ["drizzle/migrations.js", "drizzle/meta/0001_snapshot.json", "drizzle/0001_x.sql"],
      branchSql: ["drizzle/0001_x.sql"],
    });
    expect(plan).toEqual({
      shared: ["drizzle/meta/0001_snapshot.json", "drizzle/migrations.js"],
      exclusive: ["drizzle/0001_x.sql"],
      sql: ["drizzle/0001_x.sql"],
    });
  });
});

describe("recovery on a real repository", () => {
  test("the numbered snapshot, journal and migrations.js are shared; only the branch's SQL is exclusive", () => {
    const cwd = scenario();
    expect(readPlan(cwd, "main")).toEqual({
      shared: ["drizzle/meta/0001_snapshot.json", "drizzle/meta/_journal.json", "drizzle/migrations.js"],
      exclusive: ["drizzle/0001_rest_timer.sql"],
      sql: ["drizzle/0001_rest_timer.sql"],
    });
  });

  test("reset leaves exactly main's drizzle tree, main's copy of every shared path", () => {
    const cwd = scenario();
    reset(cwd, "main");
    expect(tree(cwd)).toEqual(lsMain(cwd));
    expect(read(cwd, "drizzle/meta/0001_snapshot.json")).toBe('{"v":"main-1"}');
    expect(read(cwd, "drizzle/migrations.js")).toContain("0001_session_plan_changes");
    expect(fs.existsSync(path.join(cwd, "drizzle/0001_rest_timer.sql"))).toBe(false);
    expect(sh(cwd, "diff", "--cached", "--name-only", "main", "--", "drizzle/")).toBe("");
  });

  test("the backfill Drizzle cannot derive is reported until it is carried", () => {
    const cwd = scenario();
    reset(cwd, "main");
    write(cwd, { "drizzle/0002_rest_timer.sql": CREATE_REST });
    expect(verify(cwd, "main")).toEqual([{ path: "drizzle/0001_rest_timer.sql", statement: BACKFILL_REST }]);
    write(cwd, { "drizzle/0002_rest_timer.sql": CREATE_REST + BP + BACKFILL_REST });
    expect(verify(cwd, "main")).toEqual([]);
  });

  test("a migration with no regenerated counterpart is still compared", () => {
    const cwd = scenario({ "drizzle/0002_cleanup.sql": "DELETE FROM `exercises` WHERE `id` = '';" });
    reset(cwd, "main");
    write(cwd, { "drizzle/0002_rest_timer.sql": CREATE_REST + BP + BACKFILL_REST });
    expect(verify(cwd, "main").map((m) => m.path)).toEqual(["drizzle/0002_cleanup.sql"]);
  });

  test("a statement carried into a different migration, reworded only in whitespace and comments, counts as carried", () => {
    const cwd = scenario();
    reset(cwd, "main");
    write(cwd, {
      "drizzle/0002_rest_timer.sql": `${CREATE_REST}${BP}-- other words\nINSERT INTO \`rest_timers\`   (\`id\`)\n  SELECT \`id\` FROM \`exercises\`;`,
    });
    expect(verify(cwd, "main")).toEqual([]);
  });

  test("both sides added the same SQL path: main's copy stays and every branch statement is reported", () => {
    const cwd = scenario({
      "drizzle/0001_session_plan_changes.sql": `${ADD_STATUS}${BP}UPDATE \`session_exercises\` SET \`status\` = 'done';`,
    });
    const plan = readPlan(cwd, "main");
    expect(plan.sql).toContain("drizzle/0001_session_plan_changes.sql");
    expect(plan.exclusive).not.toContain("drizzle/0001_session_plan_changes.sql");
    reset(cwd, "main");
    expect(read(cwd, "drizzle/0001_session_plan_changes.sql")).toContain("exercise_slot_id");
    expect(missing(cwd, "drizzle/0001_session_plan_changes.sql")).toEqual([
      ADD_STATUS,
      "UPDATE `session_exercises` SET `status` = 'done';",
    ]);
  });

  test("a branch that edited a migration main already ran: main's copy returns and only the added statement is reported", () => {
    const edit = "UPDATE `exercises` SET `id` = lower(`id`);";
    const cwd = scenario({ "drizzle/0000_a.sql": `CREATE TABLE \`exercises\` (\`id\` text PRIMARY KEY NOT NULL);${BP}${edit}` });
    reset(cwd, "main");
    expect(read(cwd, "drizzle/0000_a.sql")).not.toContain("lower");
    expect(missing(cwd, "drizzle/0000_a.sql")).toEqual([edit]);
  });

  test("an identical statement in one of main's migrations does not count: it ran before the branch's schema change", () => {
    const cwd = scenario({ "drizzle/0001_rest_timer.sql": CREATE_REST + BP + BACKFILL_SLOT });
    reset(cwd, "main");
    write(cwd, { "drizzle/0002_rest_timer.sql": CREATE_REST });
    expect(missing(cwd, "drizzle/0001_rest_timer.sql")).toEqual([BACKFILL_SLOT]);
  });

  test("a migration Git reports as a rename is still saved and compared", () => {
    const body = Array.from({ length: 8 }, (_, i) => `UPDATE \`exercises\` SET \`id\` = \`id\` WHERE ${i} = 0;`).join(BP);
    const cwd = scenario();
    sh(cwd, "checkout", "-q", "main");
    write(cwd, { "drizzle/0000_data.sql": body });
    sh(cwd, "checkout", "-q", "branch");
    sh(cwd, "-c", "user.name=t", "-c", "user.email=t@t", "merge", "-q", "-X", "ours", "main");
    write(cwd, { "drizzle/0000_data.sql": null, "drizzle/0009_data.sql": `${body}${BP}DELETE FROM \`exercises\`;` });
    expect(sh(cwd, "diff", "--name-status", "-M", "main...HEAD", "--", "drizzle/*.sql")).toContain("R");
    expect(readPlan(cwd, "main").sql).toContain("drizzle/0009_data.sql");
    reset(cwd, "main");
    expect(missing(cwd, "drizzle/0009_data.sql")).toHaveLength(9);
  });

  test.each([
    ["deleted on sight", ["rm", "-q"]],
    ["unstaged", ["rm", "-q", "--cached"]],
  ])("branch SQL %s before reset is still saved from HEAD, and the tree still ends as main's", (_, args) => {
    const cwd = scenario();
    sh(cwd, ...args, "drizzle/0001_rest_timer.sql");
    reset(cwd, "main");
    expect(tree(cwd)).toEqual(lsMain(cwd));
    expect(missing(cwd, "drizzle/0001_rest_timer.sql")).toEqual([CREATE_REST, BACKFILL_REST]);
  });

  test("verify refuses to pass when reset saved nothing", () => {
    expect(() => verify(scenario(), "main")).toThrow("run `reset` first");
  });

  test.each(["drizzle/0002_stale.sql", "drizzle/meta/0002_snapshot.json"])(
    "reset refuses a leftover uncommitted %s and changes nothing",
    (file) => {
      const cwd = scenario();
      fs.writeFileSync(path.join(cwd, file), "x");
      expect(() => reset(cwd, "main")).toThrow(file);
      sh(cwd, "add", file);
      expect(() => reset(cwd, "main")).toThrow(file);
      expect(read(cwd, "drizzle/0001_rest_timer.sql")).toContain("rest_timers");
    },
  );

  test.each([["rebase"], ["cherry-pick"]])(
    "in the middle of a conflicted %s, HEAD is not the branch, so plan and reset refuse",
    (operation) => {
      const cwd = scenario();
      if (operation === "cherry-pick") sh(cwd, "checkout", "-q", "main");
      const args = operation === "rebase" ? ["rebase", "main"] : ["cherry-pick", "branch"];
      expect(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd }).status).not.toBe(0);
      const before = tree(cwd);
      expect(() => readPlan(cwd, "main")).toThrow("merge origin/main instead");
      expect(() => reset(cwd, "main")).toThrow("merge origin/main instead");
      expect(tree(cwd)).toEqual(before);
    },
  );

  test("a main file the branch deleted comes back; a branch snapshot with no counterpart on main is removed", () => {
    const cwd = scenario({ "drizzle/meta/0000_snapshot.json": null, "drizzle/meta/0002_snapshot.json": '{"v":"branch-2"}' });
    expect(readPlan(cwd, "main").exclusive).toContain("drizzle/meta/0002_snapshot.json");
    reset(cwd, "main");
    expect(tree(cwd)).toEqual(lsMain(cwd));
    expect(read(cwd, "drizzle/meta/0000_snapshot.json")).toBe('{"v":0}');
  });

  test("in the middle of a conflicted merge of main, plan and reset still see the branch's own SQL", () => {
    const cwd = scenario();
    const merge = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "merge", "--no-commit", "main"], {
      cwd,
      encoding: "utf8",
    });
    expect(merge.status).not.toBe(0);
    expect(readPlan(cwd, "main").sql).toEqual(["drizzle/0001_rest_timer.sql"]);
    reset(cwd, "main");
    expect(tree(cwd)).toEqual(lsMain(cwd));
    write(cwd, { "drizzle/0002_rest_timer.sql": CREATE_REST });
    expect(verify(cwd, "main").map((m) => m.statement)).toEqual([BACKFILL_REST]);
  });

  test("a branch with no migration of its own has nothing to remove or compare", () => {
    const cwd = scenario();
    sh(cwd, "reset", "-q", "--hard", "main~1");
    expect(readPlan(cwd, "main")).toEqual({ shared: [], exclusive: [], sql: [] });
    reset(cwd, "main");
    expect(verify(cwd, "main")).toEqual([]);
  });
});

test("uncarriedStatements: another file's identical statement excuses it, a differing one does not", () => {
  expect(uncarriedStatements([{ path: "a.sql", sql: `X;${BP}Y;` }], ["Y;"])).toEqual([{ path: "a.sql", statement: "X;" }]);
});

const lsMain = (cwd: string) =>
  sh(cwd, "ls-tree", "-r", "--name-only", "main", "drizzle/")
    .split("\n")
    .filter(Boolean)
    .map((f) => f.slice("drizzle/".length))
    .sort();
