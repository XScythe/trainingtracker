import { describe, expect, test } from "bun:test";
import { type Gh, type MutationReport, publishIssue } from "../../scripts/ci/mutation-issue";

const TITLE = "Mutation testing: surviving mutants";

type Issue = { number: number; title: string; body: string; labels: string[]; author: string; state: string; pullRequest?: true };

/** A stand-in for `gh`: the repository's issues, and what the script's commands do to them. */
const fakeRepo = (issues: Issue[] = []) => {
  const gh: Gh = (args, input = "") => {
    const flag = (name: string) => args[args.indexOf(name) + 1] ?? "";
    if (args[0] === "api") {
      const creator = new URL(`https://x/${args.at(-1)}`).searchParams.get("creator");
      const listed = issues
        .filter((i) => creator === null || i.author === creator)
        .map((i) => ({ number: i.number, title: i.title, body: i.body, ...(i.pullRequest && { pull_request: {} }) }));
      // `--slurp`: one array per page.
      return JSON.stringify([listed]);
    }
    if (args[0] === "issue" && args[1] === "create") {
      const number = issues.length + 100;
      const labels = args.flatMap((a, n) => (a === "--label" ? [args[n + 1] ?? ""] : []));
      issues.push({ number, title: flag("--title"), body: input, labels, author: "github-actions[bot]", state: "open" });
      return `https://github.com/o/r/issues/${number}\n`;
    }
    if (args[0] === "issue" && args[1] === "edit") {
      const issue = issues.find((i) => i.number === Number(args[2]));
      if (!issue) throw new Error(`no issue ${args[2]}`);
      issue.body = input;
      return "";
    }
    throw new Error(`unexpected gh ${args.join(" ")}`);
  };
  return { gh, issues };
};

type Status = MutationReport["files"][string]["mutants"][number]["status"];

let ids = 0;
/** A mutant of `line` (1-based), replacing the columns `from` to `to` (1-based, `to` excluded). Stryker's ids are unique per report. */
const mutant = (status: Status, line = 1, from = 1, to = 2, replacement = "false", mutatorName = "ConditionalExpression") => ({
  id: String(ids++),
  status,
  mutatorName,
  replacement,
  location: { start: { line, column: from }, end: { line, column: to } },
});

/** `mutant` with the id the assertion names. */
const numbered = (id: number, ...args: Parameters<typeof mutant>) => ({ ...mutant(...args), id: String(id) });

const report: MutationReport = {
  files: {
    "src/domain/plates.ts": {
      source: "const heavy = weight > 20;\nconst total = bar + plates;\n",
      mutants: [
        mutant("Killed"),
        mutant("Killed"),
        mutant("Timeout"),
        numbered(41, "Survived", 1, 15, 26, "weight >= 20", "EqualityOperator"),
        numbered(42, "NoCoverage", 2, 15, 27, "bar - plates", "ArithmeticOperator"),
        mutant("CompileError"),
        mutant("Ignored"),
      ],
    },
    "src/domain/units.ts": { source: "export const lb = 2.2;\n", mutants: [mutant("Killed")] },
  },
};

const run = { url: "https://github.com/o/r/actions/runs/1", commit: "abc1234def", date: "2026-12-09" };

describe("publishIssue", () => {
  test("the first run opens a needs-triage issue with the score and the surviving mutants per file", () => {
    const repo = fakeRepo();
    publishIssue(report, run, repo.gh);

    expect(repo.issues.map((i) => [i.title, i.labels])).toEqual([[TITLE, ["needs-triage"]]]);
    const body = repo.issues[0]?.body ?? "";
    // 3 killed or timed out in plates and 1 in units, out of 6 that count: compile errors and ignored mutants do not.
    expect(body).toContain("Mutation score: **66.67%** (4 of 6 mutants detected)");
    expect(body).toContain("First score: **66.67%** on 2026-12-09, commit abc1234, [run](https://github.com/o/r/actions/runs/1)");
    expect(body).toContain("<summary>src/domain/plates.ts: 2 surviving, score 60.00%</summary>");
    expect(body).toContain("- line 1, column 15: `weight > 20` → `weight >= 20` (EqualityOperator, mutant 41)");
    expect(body).toContain("- line 2, column 15: `bar + plates` → `bar - plates` (ArithmeticOperator, mutant 42, no test runs it)");
    expect(body).not.toContain("src/domain/units.ts");
  });

  test("a re-run updates the same issue, keeping the first score and the labels a human set", () => {
    const repo = fakeRepo();
    publishIssue(report, run, repo.gh);
    Object.assign(repo.issues[0] ?? {}, { labels: ["ready-for-human"], state: "closed" });
    // Every mutant of units survives this time and plates is gone.
    const later: MutationReport = { files: { "src/domain/units.ts": { source: "x\n", mutants: [mutant("Survived")] } } };
    publishIssue(later, { url: "https://github.com/o/r/actions/runs/2", commit: "fedcba9876", date: "2026-12-16" }, repo.gh);
    publishIssue(later, { url: "https://github.com/o/r/actions/runs/3", commit: "0123456789", date: "2026-12-23" }, repo.gh);

    expect(repo.issues.map((i) => [i.labels, i.state])).toEqual([[["ready-for-human"], "closed"]]);
    const body = repo.issues[0]?.body ?? "";
    expect(body).toContain("Mutation score: **0.00%** (0 of 1 mutants detected) on 2026-12-23");
    expect(body).toContain("First score: **66.67%** on 2026-12-09, commit abc1234, [run](https://github.com/o/r/actions/runs/1)");
    expect(body).toContain("src/domain/units.ts: 1 surviving");
    expect(body).not.toContain("src/domain/plates.ts");
  });

  test("only the workflow's own issue is updated: not another author's, a pull request or another title", () => {
    const others: Issue[] = [
      { number: 1, title: TITLE, body: "a stranger's", labels: [], author: "someone", state: "open" },
      { number: 2, title: TITLE, body: "a bot PR", labels: [], author: "github-actions[bot]", state: "open", pullRequest: true },
      { number: 3, title: `${TITLE} (old)`, body: "another title", labels: [], author: "github-actions[bot]", state: "open" },
    ];
    const repo = fakeRepo(others.map((i) => ({ ...i })));
    publishIssue(report, run, repo.gh);

    expect(repo.issues.slice(0, 3)).toEqual(others);
    expect(repo.issues).toHaveLength(4);
    expect(repo.issues[3]?.title).toBe(TITLE);
  });

  test("a mutant of several lines, backticks or long code stays one readable list item", () => {
    const source = ["const label = `kg ${n}`;", "if (heavy) {", "  add(plate);", "}", `const long = "${"a".repeat(200)}";`].join("\n");
    const mutants = [
      numbered(1, "Survived", 1, 15, 24, "``", "StringLiteral"),
      {
        ...numbered(2, "Survived", 2, 12, 2, "{}", "BlockStatement"),
        location: { start: { line: 2, column: 12 }, end: { line: 4, column: 2 } },
      },
      numbered(3, "Survived", 5, 14, 216, '""', "StringLiteral"),
    ];
    const repo = fakeRepo();
    publishIssue({ files: { "src/domain/units.ts": { source, mutants } } }, run, repo.gh);

    const body = repo.issues[0]?.body ?? "";
    expect(body).toContain("- line 1, column 15: `` `kg ${n}` `` → ``` `` ``` (StringLiteral, mutant 1)");
    expect(body).toContain("- line 2, column 12: `{ add(plate); }` → `{}` (BlockStatement, mutant 2)");
    expect(body).toContain(`- line 5, column 14: \`"${"a".repeat(78)}…\` → \`""\` (StringLiteral, mutant 3)`);
  });

  test("mutants that read the same are told apart by their column and Stryker id", () => {
    // `src/domain/gym-profile.ts:117`, with the columns and ids of its surviving string literals in the first report.
    const units =
      '  return atTwoDecimals(load, "kg") === atTwoDecimals(max, "kg") || atTwoDecimals(load, "lb") === atTwoDecimals(max, "lb");';
    // Two calls that differ only after the snippet is cut short.
    const long = `${"a".repeat(90)}1; ${"a".repeat(90)}2;`;
    const files = {
      "src/domain/gym-profile.ts": {
        source: units,
        mutants: [549, 550, 553, 554].map((id, n) =>
          numbered(id, "Survived", 1, [30, 59, 88, 117][n], [34, 63, 92, 121][n], '""', "StringLiteral"),
        ),
      },
      "src/domain/plates.ts": {
        // Line 2 differs from itself only in spacing once flattened; line 3 holds one expression nested in another.
        source: [long, "f(a  + b); f(a + b);", "x && y && z;"].join("\n"),
        mutants: [
          numbered(1, "Survived", 1, 1, 92),
          numbered(2, "Survived", 1, 94, 185),
          numbered(3, "NoCoverage", 2, 3, 9),
          numbered(4, "NoCoverage", 2, 14, 19),
          // Same start, replacement and mutator: only the end differs, then nothing at all.
          numbered(5, "Survived", 3, 1, 7),
          numbered(6, "Survived", 3, 1, 12),
          numbered(7, "Survived", 3, 1, 12),
        ],
      },
    };
    const repo = fakeRepo();
    publishIssue({ files }, run, repo.gh);

    const rows = (repo.issues[0]?.body ?? "").split("\n").filter((line) => line.startsWith("- line "));
    const cut = `\`${"a".repeat(79)}…\``;
    const plus = "`a + b` → `false` (ConditionalExpression";
    expect(rows).toEqual([
      '- line 1, column 30: `"kg"` → `""` (StringLiteral, mutant 549)',
      '- line 1, column 59: `"kg"` → `""` (StringLiteral, mutant 550)',
      '- line 1, column 88: `"lb"` → `""` (StringLiteral, mutant 553)',
      '- line 1, column 117: `"lb"` → `""` (StringLiteral, mutant 554)',
      `- line 1, column 1: ${cut} → \`false\` (ConditionalExpression, mutant 1)`,
      `- line 1, column 94: ${cut} → \`false\` (ConditionalExpression, mutant 2)`,
      `- line 2, column 3: ${plus}, mutant 3, no test runs it)`,
      `- line 2, column 14: ${plus}, mutant 4, no test runs it)`,
      "- line 3, column 1: `x && y` → `false` (ConditionalExpression, mutant 5)",
      "- line 3, column 1: `x && y && z` → `false` (ConditionalExpression, mutant 6)",
      "- line 3, column 1: `x && y && z` → `false` (ConditionalExpression, mutant 7)",
    ]);
  });

  test("more survivors than an issue body holds are counted and left to the report artifact", () => {
    const files = Object.fromEntries(
      ["a", "b", "c"].map((name) => [
        `src/domain/${name}.ts`,
        { source: "const heavy = weight > 20;\n", mutants: Array.from({ length: 900 }, () => mutant("Survived", 1, 15, 26)) },
      ]),
    );
    const repo = fakeRepo();
    publishIssue({ files }, run, repo.gh);

    const body = repo.issues[0]?.body ?? "";
    // GitHub rejects an issue body over 65,536 characters.
    expect(body.length).toBeLessThanOrEqual(65_536);
    for (const name of ["a", "b", "c"]) expect(body).toContain(`<summary>src/domain/${name}.ts: 900 surviving, score 0.00%</summary>`);
    const listed = body.split("\n").filter((line) => line.startsWith("- line ")).length;
    const left = [...body.matchAll(/^- (\d+) more in the report artifact$/gm)].reduce((sum, m) => sum + Number(m[1]), 0);
    expect(listed).toBeGreaterThan(500);
    expect(listed + left).toBe(2700);
  });

  test("a run without survivors says so", () => {
    const repo = fakeRepo();
    publishIssue({ files: { "src/domain/units.ts": { source: "x\n", mutants: [mutant("Killed")] } } }, run, repo.gh);

    expect(repo.issues[0]?.body).toContain("No surviving mutants.");
  });
});
