// How a branch whose migrations come before main's recovers (see migration-order.ts), during an uncommitted merge of
// origin/main. What to keep, remove and compare is decided from what Git reports:
//   plan    lists the drizzle files the branch changed that main also has (main's copy stays), the ones only the branch
//           has (removed), and the branch's SQL (saved).
//   reset   saves that SQL's statements, puts main's whole drizzle tree in place and removes only the branch's files.
//   verify  lists every saved statement that no migration added since has: for example a backfill, which
//           `drizzle-kit generate` cannot derive from the schema.
// A statement is the text between `--> statement-breakpoint` markers, compared token by token: comments and the space
// between tokens are ignored; string literals, quoted names and letter case are not. verify does not check where a
// statement was carried to, what it does to rows, or whether a differently written statement has the same effect.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const BREAKPOINT = "--> statement-breakpoint";
const TOKEN = /(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\s+)|'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|[\p{L}\p{N}_$]+|[\s\S]/gu;

/** A SQL file's statements: `text` as written, `key` its tokens without comments and spacing. */
function statements(sql: string) {
  return sql.split(BREAKPOINT).flatMap((part) => {
    const tokens = [...part.matchAll(TOKEN)].filter((match) => match[1] === undefined).map((match) => match[0]);
    return tokens.length === 0 ? [] : [{ text: part.trim(), key: JSON.stringify(tokens) }];
  });
}

type SqlFile = { path: string; sql: string };

/** Removes from `old` one statement for each equal statement in `have`, so a statement run twice is needed twice. */
function without<T extends { key: string }>(old: T[], have: { key: string }[]): T[] {
  const left = new Map<string, number>();
  for (const { key } of have) left.set(key, (left.get(key) ?? 0) + 1);
  return old.filter(({ key }) => {
    const count = left.get(key) ?? 0;
    left.set(key, count - 1);
    return count <= 0;
  });
}

/** Every statement in `old` that the SQL in `current` does not have, in order. */
export function uncarriedStatements(old: SqlFile[], current: string[]) {
  return without(
    old.flatMap((file) => statements(file.sql).map((statement) => ({ ...statement, path: file.path }))),
    current.flatMap(statements),
  ).map(({ path: file, text }) => ({ path: file, statement: text }));
}

type RecoveryInputs = {
  /** `git ls-tree -r --name-only origin/main drizzle/` */
  mainTree: string[];
  /** `git ls-tree -r --name-only HEAD drizzle/` */
  branchTree: string[];
  /** `git diff --no-renames --name-only origin/main...HEAD -- drizzle/` */
  branchChanged: string[];
  /** `git diff --no-renames --name-only --diff-filter=AM origin/main...HEAD -- 'drizzle/*.sql'` */
  branchSql: string[];
};

export function recoveryPlan({ mainTree, branchTree, branchChanged, branchSql }: RecoveryInputs) {
  const main = new Set(mainTree);
  const exclusive = branchTree.filter((file) => !main.has(file)).sort();
  return {
    /** Paths both sides have and the branch changed (the numbered snapshot, journal, migrations.js): main's copy stays. */
    shared: branchChanged.filter((file) => main.has(file)).sort(),
    /** Paths only the branch has: its own migrations' SQL and snapshots. Nothing else is removed. */
    exclusive,
    /** SQL the branch added or edited, and any other SQL about to be removed. */
    sql: [...new Set([...branchSql, ...exclusive.filter((file) => file.endsWith(".sql"))])].sort(),
  };
}

const tryGit = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" });

const git = (cwd: string, ...args: string[]) => {
  const result = tryGit(cwd, ...args);
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout;
};

const lines = (output: string) => output.split("\n").filter((line) => line !== "");

/** `git ls-tree -r --name-only <rev> drizzle/` */
const tracked = (cwd: string, rev: string) => lines(git(cwd, "ls-tree", "-r", "--name-only", rev, "drizzle/"));

const gitPath = (cwd: string, name: string) => path.resolve(cwd, git(cwd, "rev-parse", "--git-path", name).trim());

/** During a rebase or cherry-pick HEAD is the other side, so a plan read from it would miss the branch's SQL. */
const requireBranchAtHead = (cwd: string) => {
  const rebasing = ["rebase-merge", "rebase-apply"].some((name) => fs.existsSync(gitPath(cwd, name)));
  if (rebasing || tryGit(cwd, "rev-parse", "-q", "--verify", "CHERRY_PICK_HEAD").status === 0)
    throw new Error("A rebase or cherry-pick is in progress: abort it and merge origin/main instead.");
};

export function readPlan(cwd: string, main = "origin/main") {
  requireBranchAtHead(cwd);
  const diff = (...args: string[]) => lines(git(cwd, "diff", "--no-renames", "--name-only", ...args));
  return recoveryPlan({
    mainTree: tracked(cwd, main),
    branchTree: tracked(cwd, "HEAD"),
    branchChanged: diff(`${main}...HEAD`, "--", "drizzle/"),
    branchSql: diff("--diff-filter=AM", `${main}...HEAD`, "--", "drizzle/*.sql"),
  });
}

const savedDir = (cwd: string) => gitPath(cwd, "migration-recovery");
const TO_CARRY = "to-carry.json";

const filesUnder = (cwd: string, dir: string): string[] =>
  fs
    .readdirSync(path.join(cwd, dir), { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? filesUnder(cwd, `${dir}/${entry.name}`) : [`${dir}/${entry.name}`]));

/** The statements of `file` at HEAD that are not history both the merge base and main already have at that path. */
const ownStatements = (cwd: string, main: string, base: string, file: string): SqlFile[] => {
  const at = (rev: string) => {
    const result = tryGit(cwd, "show", `${rev}:${file}`);
    return result.status === 0 ? statements(result.stdout) : [];
  };
  const onMain = at(main);
  const ran = at(base).filter(({ key }) => onMain.some((other) => other.key === key));
  return without(at("HEAD"), ran).map(({ text }) => ({ path: file, sql: text }));
};

/** Saves the branch's SQL as committed at HEAD in the Git directory, then makes drizzle/ exactly main's. */
export function reset(cwd: string, main = "origin/main") {
  const plan = readPlan(cwd, main);
  const known = new Set([...tracked(cwd, "HEAD"), ...tracked(cwd, main)]);
  const leftover = filesUnder(cwd, "drizzle").filter((file) => !known.has(file));
  if (leftover.length > 0)
    throw new Error(`Neither HEAD nor ${main} has these files; move them out of drizzle/ first: ${leftover.join(", ")}`);

  const dir = savedDir(cwd);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "drizzle"), { recursive: true });
  for (const file of plan.sql) fs.writeFileSync(path.join(dir, file), git(cwd, "show", `HEAD:${file}`));
  const base = git(cwd, "merge-base", main, "HEAD").trim();
  fs.writeFileSync(path.join(dir, TO_CARRY), JSON.stringify(plan.sql.flatMap((file) => ownStatements(cwd, main, base, file))));

  git(cwd, "checkout", main, "--", "drizzle");
  if (plan.exclusive.length > 0) git(cwd, "rm", "-f", "-q", "--ignore-unmatch", "--", ...plan.exclusive);
  // A file already unstaged is untracked now, which `git rm` leaves on disk.
  for (const file of plan.exclusive) fs.rmSync(path.join(cwd, file), { force: true });
  return plan;
}

/** The saved statements missing from the migrations main does not have: only those run after main's. */
export function verify(cwd: string, main = "origin/main") {
  const saved = path.join(savedDir(cwd), TO_CARRY);
  if (!fs.existsSync(saved)) throw new Error("Nothing saved to compare: run `reset` first.");
  const onMain = new Set(tracked(cwd, main));
  const added = filesUnder(cwd, "drizzle").filter((file) => file.endsWith(".sql") && !onMain.has(file));
  return uncarriedStatements(
    JSON.parse(fs.readFileSync(saved, "utf8")) as SqlFile[],
    added.map((file) => fs.readFileSync(path.join(cwd, file), "utf8")),
  );
}

if (import.meta.main) {
  const [command] = process.argv.slice(2);
  const cwd = process.cwd();
  if (command === "plan") {
    console.log(JSON.stringify(readPlan(cwd), null, 2));
  } else if (command === "reset") {
    console.log(JSON.stringify(reset(cwd), null, 2));
    console.log(`The branch's SQL is saved in ${savedDir(cwd)}. Next: \`bun run drizzle-kit generate\`, then \`verify\`.`);
  } else if (command === "verify") {
    const missing = verify(cwd);
    for (const { path: file, statement } of missing) console.log(`not carried from ${file}:\n${statement}\n`);
    if (missing.length > 0) {
      console.log(`${missing.length} statement(s) to carry into a new migration, or to account for one by one.`);
      process.exitCode = 1;
    } else console.log("every saved statement is in a new migration");
  } else {
    console.error("usage: bun scripts/migration-recovery.ts plan | reset | verify");
    process.exitCode = 2;
  }
}
