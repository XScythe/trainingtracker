import { describe, expect, test } from "bun:test";
import { checkTestInternals } from "./test-internals";

// The probes are built from parts so this file's own lines do not match the rules it tests.
const E = "expect";
const problemsIn = (file: string, ...lines: string[]) => checkTestInternals([{ path: file, text: () => lines.join("\n") }]);

describe("raw table or schema read, as in #83, #86, #89 and #91", () => {
  const dataTest = "src/data/sessions.test.ts";
  test.each([
    ["a drizzle select", `${E}(await db.select().from(sessionExercises)).toHaveLength(0);`],
    ["a raw SELECT", `${E}(db.all(sql\`SELECT * FROM cardio_logs\`)).toEqual([]);`],
    ["a raw read through get", "const row = db.get(sql`count`);"],
    ["sqlite_master", "const tables = db.all(sql`name FROM sqlite_master`);"],
    ["sqlite_schema", "const tables = names(sqlite_schema);"],
  ])("flags %s in a data test and in a screen test", (_, line) => {
    expect(problemsIn(dataTest, line)).toHaveLength(1);
    expect(problemsIn("tests/session.test.tsx", line)).toHaveLength(1);
  });

  test("lets seeding through: only reading the database back is flagged", () => {
    expect(
      problemsIn(dataTest, "db.run(sql`INSERT INTO sessions (id) VALUES ('s1')`);", "db.run(sql`UPDATE sessions SET title = 'x'`);"),
    ).toEqual([]);
  });

  test("names the file and line, and the way out", () => {
    const [problem] = problemsIn(dataTest, "const a = 1;", `${E}(db.select()).toEqual([]);`);
    expect(problem).toContain("src/data/sessions.test.ts:2 ");
    expect(problem).toContain("api.getSession");
    expect(problem).toContain("internals-ok");
  });
});

describe("host-node .props.children, as in #83", () => {
  const line = "const names = () => screen.queryAllByTestId('n').map((e) => e.props.children as string);";
  test("is flagged in a screen test", () => {
    expect(problemsIn("tests/session.test.tsx", line)).toHaveLength(1);
    expect(problemsIn("src/components/Thing.test.tsx", line)).toHaveLength(1);
  });
  test("other props are not flagged", () => {
    expect(problemsIn("tests/session.test.tsx", `${E}(screen.getByLabelText('x').props.value).toBe(false);`)).toEqual([]);
  });
});

describe("workflow step trail, as in #90", () => {
  test("is flagged in a factory test, whether the trail is a local or a property", () => {
    expect(problemsIn("factory/scripts/dispatch-cap.test.ts", `${E}(steps).not.toContain("ready");`)).toHaveLength(1);
    expect(problemsIn("factory/scripts/dispatch-cap.test.ts", `${E}(run.steps).toEqual(["a"]);`)).toHaveLength(1);
  });
  test("asserting what a run produced is fine", () => {
    expect(problemsIn("factory/scripts/dispatch-cap.test.ts", `${E}(brief).toContain("Resume");`, `${E}(stepCount).toBe(1);`)).toEqual([]);
  });
});

describe("scope", () => {
  test("rules apply only to the test files of their own folders", () => {
    const readsTables = `${E}(db.select()).toEqual([]);`;
    expect(problemsIn("src/data/sessions.ts", readsTables)).toEqual([]);
    expect(problemsIn("factory/scripts/status.test.ts", readsTables)).toEqual([]);
    expect(problemsIn("src/data/testing.ts", readsTables)).toEqual([]);
    expect(problemsIn("tests/session.test.tsx", `${E}(steps).toEqual([]);`)).toEqual([]);
  });
  test("comment lines that name a pattern are not flagged", () => {
    expect(problemsIn("src/data/a.test.ts", "// never db.select( here", " * reads sqlite_master", "/* SELECT x FROM y */")).toEqual([]);
  });
});

describe("escape hatches", () => {
  const read = `${E}(db.all(sql\`SELECT id FROM seed\`)).toEqual([]);`;
  test("`// internals-ok: <reason>` on the line above or the same line lets one site through", () => {
    expect(problemsIn("src/data/a.test.ts", "// internals-ok: the migration test reads a table the API never exposes", read)).toEqual([]);
    expect(problemsIn("src/data/a.test.ts", `${read} // internals-ok: seed table`)).toEqual([]);
  });
  test("a marker without a reason, or two lines up, does not", () => {
    expect(problemsIn("src/data/a.test.ts", "// internals-ok:", read)).toHaveLength(1);
    expect(problemsIn("src/data/a.test.ts", "// internals-ok: reason", "const x = 1;", read)).toHaveLength(1);
  });
  test("an allowlisted legacy file passes only with a reason", () => {
    const files = [{ path: "tests/old.test.tsx", text: () => "const n = e.props.children;" }];
    expect(checkTestInternals(files, { testInternalsAllowlist: [{ path: "tests/old.test.tsx", reason: "legacy" }] })).toEqual([]);
    expect(checkTestInternals(files, { testInternalsAllowlist: [{ path: "tests/old.test.tsx", reason: " " }] }).length).toBeGreaterThan(1);
  });
});
