/**
 * `CODING_STANDARDS.md` says tests go through a module's public interface and never assert on internals. Six PRs in a row
 * (#83, #84, #86, #89, #90, #91) reached review with the same blocking finding, so the shapes it keeps taking are checked here:
 * a regular-expression scan of test files, run by `repo-guards.ts` as part of `bun run check`.
 *
 * Seeding is not asserting: `db.run(sql`INSERT …`)` stays allowed. What is flagged is *reading* the database or a host node back.
 * A site that really must (a migration test reading a table the data API never exposes) says why on the line above or the same
 * line: `// internals-ok: <reason>`. A whole legacy file goes in `testInternalsAllowlist` in `factory/repo-guards.json`, with a reason.
 */

export type TestInternalsAllowlist = { testInternalsAllowlist?: { path: string; reason: string }[] };
export type TestFile = { path: string; text: () => string };

type Rule = { name: string; appliesTo: (file: string) => boolean; pattern: RegExp; instead: string };

const underApp = (f: string) => /^(src|tests)\//.test(f);

const RULES: Rule[] = [
  {
    name: "raw table or schema read",
    appliesTo: underApp,
    pattern: /\b(sqlite_master|sqlite_schema)\b|\.(select|selectDistinct)\(|\.(all|get|values)\(\s*sql\b|\bSELECT\b.+\bFROM\b/,
    instead: "assert through the data API (`api.getSession(...)`, `api.list...`), not the tables behind it",
  },
  {
    name: "host-node `.props.children`",
    appliesTo: (f) => /^(src|tests)\/.*\.test\.tsx$/.test(f),
    pattern: /\.props\.children\b/,
    instead: "assert rendered text with `toHaveTextContent` or a text query, so wrapping the same text in another `Text` still passes",
  },
  {
    name: "workflow step trail",
    appliesTo: (f) => /^factory\/scripts\/[^/]*\.test\.ts$/.test(f),
    pattern: /\bexpect\(\s*(\w+\.)?steps\b/,
    instead:
      "assert what the workflow produced (the rendered brief, the comment or PR it wrote, the collaborator it called), not the order of its step names",
  },
];

const MARKER = /\/\/\s*internals-ok:\s*\S/;

/** Test files the rules read: `*.test.ts` / `*.test.tsx` under `src/`, `tests/` and `factory/scripts/`. */
export const isTestFile = (file: string): boolean => /^(src|tests|factory\/scripts)\/.*\.test\.tsx?$/.test(file);

const isCommentLine = (line: string) => /^\s*(\/\/|\/\*|\*)/.test(line);

export const checkTestInternals = (files: TestFile[], allowlist: TestInternalsAllowlist = {}): string[] => {
  const problems: string[] = [];
  const legacy = new Map((allowlist.testInternalsAllowlist ?? []).map((e) => [e.path, e.reason]));
  for (const [file, reason] of legacy) if (!reason.trim()) problems.push(`test-internals allowlist entry ${file} needs a reason`);
  for (const f of files) {
    const file = f.path;
    if (!isTestFile(file) || legacy.get(file)?.trim()) continue;
    const lines = f.text().split("\n");
    for (const [i, line] of lines.entries()) {
      if (isCommentLine(line) || MARKER.test(line) || MARKER.test(lines[i - 1] ?? "")) continue;
      for (const rule of RULES) {
        if (rule.appliesTo(file) && rule.pattern.test(line)) {
          problems.push(
            `${file}:${i + 1} tests must not assert on internals (${rule.name}): ${rule.instead}. ` +
              `If the internal read is the point (for example a migration test), add \`// internals-ok: <reason>\` on the line above (CODING_STANDARDS.md, Tests).`,
          );
        }
      }
    }
  }
  return problems;
};
