import { describe, expect, test } from "bun:test";
import { checkTestInternals, isTestFile, scopeOf } from "./test-internals";

// The probes are plain strings, and the guard reads this file as code: a probe inside a string is never itself a finding.
const problemsIn = (file: string, ...lines: string[]) => checkTestInternals([{ path: file, text: () => lines.join("\n") }]);
const dataTest = "src/data/sessions.test.ts";
const screenTest = "tests/session.test.tsx";
const factoryTest = "factory/scripts/dispatch-cap.test.ts";

describe("raw table or schema read, as in #83, #86, #89 and #91", () => {
  const reads: [string, string][] = [
    ["a drizzle select", "expect(await db.select().from(sessionExercises)).toHaveLength(0);"],
    ["a drizzle selectDistinct", "const rows = await db.selectDistinct({ id: t.id }).from(t);"],
    ["a transaction's select", "const rows = tx.select().from(t).where(eq(t.id, 1));"],
    ["a select split over lines", "const rows = await db\n  .select({ id: t.id })\n  .from(t);"],
    ["a raw SELECT through all", "expect(db.all(sql`SELECT * FROM cardio_logs`)).toEqual([]);"],
    ["a lowercase select", "expect(db.all(sql`select * from cardio_logs`)).toEqual([]);"],
    ["a WITH query", "expect(db.all(sql`WITH s AS (SELECT 1) SELECT * FROM s`)).toEqual([]);"],
    ["a SELECT after a comment", "expect(db.all(sql`/* c */ SELECT id FROM t`)).toEqual([]);"],
    ["a raw read through get", "const row = db.get(sql`count`);"],
    ["a raw read through values", "const row = db.values(sql`SELECT id FROM t`);"],
    ["an interpolated SELECT", "const row = db.all(sql`SELECT id FROM ${t} WHERE id = ${id}`);"],
    ["sql.raw", "const row = db.all(sql.raw('SELECT id FROM t'));"],
    ["an expo-sqlite read with a plain string", "const rows = sqlite.getAllSync('SELECT id FROM t');"],
    ["a plain template literal", "const rows = sqlite.getFirstAsync(`SELECT id FROM t`);"],
    ["sqlite_master", "const tables = db.all(sql`name FROM sqlite_master`);"],
    ["sqlite_schema", "const tables = names(sqlite_schema);"],
    ["sqlite_master as an identifier", "const rows = await db.select().from(sqlite_master);"],
  ];
  // The shapes the first version of this guard left to review: the value is followed to where it came from.
  const indirect: [string, string][] = [
    ["a select whose from is on another statement", "const q = db.select();\nconst rows = await q.from(t);"],
    ["a select held through two locals", "const q = db.selectDistinct();\nconst again = q;\nawait again.from(t);"],
    ["a relational findMany", "expect(await db.query.sessions.findMany()).toEqual([]);"],
    ["a relational findFirst", "const row = await tx.query.sessions.findFirst({ where });"],
    ["a relational table held in a local", "const table = db.query.sessions;\nawait table.findMany();"],
    ["a row count", "expect(await db.$count(sessions)).toBe(0);"],
    ["a prepared SELECT", "const rows = db.$client.prepare('SELECT * FROM cardio_logs').all();"],
    [
      "a prepared statement read later",
      "const statement = sqlite.prepareSync(`SELECT id FROM t WHERE id = ${id}`);\nstatement.executeSync();",
    ],
    ["a driver query", "const rows = sqlite.query('select id from t').all();"],
    ["a driver exec of a WITH query", "sqlite.exec('WITH s AS (SELECT 1) SELECT * FROM s');"],
    ["a read PRAGMA", "const columns = sqlite.prepare('PRAGMA table_info(sessions)').all();"],
    ["SQL held in a local", "const q = sql`SELECT * FROM t`;\nexpect(db.all(q)).toEqual([]);"],
    ["a driver string held in a local", "const q = 'SELECT id FROM t';\nsqlite.getAllSync(q);"],
  ];
  test.each(indirect)("flags %s", (_, source) => {
    expect(problemsIn(dataTest, source)).toHaveLength(1);
    expect(problemsIn(screenTest, source)).toHaveLength(1);
  });

  test.each(reads)("flags %s in a data test and in a screen test", (_, source) => {
    expect(problemsIn(dataTest, source).length).toBeGreaterThan(0);
    expect(problemsIn(screenTest, source).length).toBeGreaterThan(0);
  });
  test("a nested test file is read too", () => {
    expect(problemsIn("src/data/deep/er/a.test.ts", reads[0][1])).toHaveLength(1);
  });

  const seeding: [string, string][] = [
    ["INSERT … VALUES", "db.run(sql`INSERT INTO sessions (id) VALUES ('s1')`);"],
    ["INSERT … SELECT … FROM", "db.run(sql`INSERT INTO sessions SELECT * FROM seed_sessions`);"],
    ["INSERT … SELECT over lines", "db.run(sql`\n  INSERT INTO sessions\n  SELECT * FROM seed_sessions\n`);"],
    ["INSERT … RETURNING through get", "const row = db.get(sql`INSERT INTO sessions (id) VALUES ('s1') RETURNING id`);"],
    ["INSERT … RETURNING through all", "const rows = db.all(sql`INSERT INTO t (a) VALUES (1) RETURNING a`);"],
    ["INSERT with an interpolated table", "db.run(sql`INSERT INTO ${t} SELECT * FROM seed`);"],
    ["lowercase insert … select", "db.run(sql`insert into t select * from seed`);"],
    ["INSERT after a comment", "db.run(sql`-- seed\nINSERT INTO t SELECT * FROM seed`);"],
    ["UPDATE", "db.run(sql`UPDATE sessions SET title = 'x'`);"],
    ["UPDATE … FROM", "db.run(sql`UPDATE t SET a = s.a FROM seed s WHERE s.id = t.id`);"],
    ["DELETE … FROM", "db.run(sql`DELETE FROM sessions`);"],
    ["REPLACE", "db.run(sql`REPLACE INTO t SELECT * FROM seed`);"],
    ["CREATE TABLE … AS SELECT", "db.run(sql`CREATE TABLE seed AS SELECT * FROM old`);"],
    ["a plain string write", "sqlite.getAllSync('INSERT INTO t SELECT * FROM seed RETURNING id');"],
    ["a run of SQL text that is not a read", "db.run(sql`SELECT 1`);"],
    ["a drizzle insert", "await db.insert(sessions).values({ id: 's1' });"],
    ["a drizzle update", "await db.update(sessions).set({ title: 'x' }).where(eq(sessions.id, 's1'));"],
  ];
  test.each(seeding)("lets seeding through: %s", (_, source) => {
    expect(problemsIn(dataTest, source)).toEqual([]);
    expect(problemsIn(screenTest, source)).toEqual([]);
  });

  const notDatabases: [string, string][] = [
    ["select on a non-database object", "selector.select(values);"],
    ["select on a component helper", "const picked = picker.select({ id: 1 });"],
    ["a select whose result is not queried", "const choice = menu.select('a').then(done);"],
    ["Map get with a key", "const v = cache.get(key);"],
    ["Map get with a string key", "const v = cache.get('SELECT id FROM t');"],
    ["values on an object", "const v = Object.values(sql);"],
    ["query on a search helper", "const hit = index.query(text);"],
    ["a write PRAGMA", "sqlite.exec('PRAGMA foreign_keys = ON');"],
    ["a seeding exec", "sqlite.exec(\"INSERT INTO t (a) VALUES ('x')\");"],
    ["a prepared insert", "sqlite.prepare('INSERT INTO t (a) VALUES (?)').run('x');"],
    ["a regex exec", "const m = /with (\\d+)/.exec('with 2 plates');"],
    ["prepare on something that is not a database", "await first.prepare(context);"],
    ["findFirst on something that is not a relational query", "const hit = list.findFirst(predicate);"],
    ["from on something that is not a select", "const q = Array.from(ids);\nconst r = Buffer.from(q);"],
    ["a parameter that shadows a query's name", "const q = db.select();\nconst f = (q: Dates) => q.from(today);"],
  ];
  test.each(notDatabases)("does not flag %s", (_, source) => {
    expect(problemsIn(dataTest, source)).toEqual([]);
  });
});

describe("source text that only looks like a pattern", () => {
  const harmless: [string, string[]][] = [
    ["a whole-line comment", ["// never db.select().from(x) here, or SELECT * FROM t, or sqlite_master"]],
    ["a trailing comment on a table read pattern", ["const a = 1; // db.select().from(t) and SELECT * FROM t"]],
    ["a trailing comment for sqlite_master", ["const a = 1; // reads sqlite_master"]],
    ["a trailing comment for props.children", ["const a = 1; // e.props.children"]],
    ["a trailing comment for the step trail", ["const a = 1; // expect(steps).toEqual([])"]],
    [
      "a block comment that continues without a star",
      ["/*", "db.select().from(t)", "SELECT * FROM t", "expect(steps)", "e.props.children", "*/"],
    ],
    ["a block comment closed on the same line", ["const a = 1; /* SELECT * FROM t */"]],
    ["a JSDoc block", ["/**", " * reads sqlite_master", " */"]],
    ["a test title naming the pattern", ["test('SELECT * FROM t is never run, db.select().from(t) neither', () => {});"]],
    ["a describe title naming the pattern", ["describe(`reads sqlite_master and e.props.children`, () => {});"]],
    ["a fixture string with SQL words", ["const label = { name: 'SELECT a time FROM the list' };"]],
    ["a fixture string with SQL in a screen", ["render(<Text>SELECT your plan FROM the menu</Text>);"]],
    ["a fixture holding a whole statement", ["const seedSql = 'SELECT * FROM seed';", "const doc = `SELECT * FROM seed`;"]],
    ["a fixture object with a steps key", ["const fixture = { steps: ['a'], expectSteps: 'expect(steps)' };"]],
  ];
  test.each(harmless)("is not flagged: %s", (_, lines) => {
    expect(problemsIn(dataTest, ...lines)).toEqual([]);
    expect(problemsIn(screenTest, ...lines)).toEqual([]);
    expect(problemsIn(factoryTest, ...lines)).toEqual([]);
  });
  test("JSX text that holds a pattern is not flagged", () => {
    expect(problemsIn(screenTest, "render(<Text>e.props.children and sqlite_master and SELECT * FROM t</Text>);")).toEqual([]);
    expect(problemsIn(screenTest, "render(<Text>{'ok'} // expect(steps)</Text>);", "const a = 1; // e.props.children")).toEqual([]);
  });
  test("a pattern in code on the line after a trailing comment is still flagged", () => {
    expect(problemsIn(dataTest, "const a = 1; // fine", "db.select().from(t);")).toHaveLength(1);
  });
  test("a pattern after a block comment on the same line is still flagged", () => {
    expect(problemsIn(dataTest, "/* note */ db.select().from(t);")).toHaveLength(1);
  });
});

describe("host-node .props.children, as in #83", () => {
  const children: [string, string][] = [
    ["a read", "const names = () => screen.queryAllByTestId('n').map((e) => e.props.children as string);"],
    ["an optional read", "const first = node?.props?.children;"],
    ["a bracket read", "const first = node.props['children'];"],
    ["a destructured read", "const { children } = node.props;"],
    ["a renamed destructured read", "const { children: kids } = node.props;"],
    ["a read through a call", "const t = screen.getByText('x').props.children;"],
  ];
  test.each(children)("is flagged in a screen test: %s", (_, source) => {
    expect(problemsIn(screenTest, source)).toHaveLength(1);
    expect(problemsIn("src/components/Thing.test.tsx", source)).toHaveLength(1);
    expect(problemsIn("src/components/deep/er/Thing.test.tsx", source)).toHaveLength(1);
  });
  const others: [string, string][] = [
    ["another prop", "expect(screen.getByLabelText('x').props.value).toBe(false);"],
    ["a component's own props", "const Wrap = (props: { children: string }) => <View>{props.children}</View>;"],
    ["destructured props of a component", "const Wrap = ({ children }: { children: string }) => <View>{children}</View>;"],
    ["children as a plain key", "const node = { children: 2, parent: null };"],
    ["a destructured other prop", "const { value } = node.props;"],
  ];
  test.each(others)("is not flagged: %s", (_, source) => {
    expect(problemsIn(screenTest, source)).toEqual([]);
  });
});

describe("the rendered tree walked by hand, as in #118 and #131", () => {
  /** Each way to hold a rendered node, as lines that end with `node` naming one. */
  const rendered: [string, string][] = [
    ["a query", "const node = screen.getByText('Deadlift');"],
    ["an awaited query", "const node = await screen.findByLabelText('Reps');"],
    ["a scoped query", "const node = within(screen.getByTestId('list')).getByRole('switch');"],
    ["a query held by a helper", "const list = () => within(screen.getByTestId('list'));\nconst node = list().getByText('x');"],
    ["a query destructured from render", "const { getByText } = await render(<A />);\nconst node = getByText('x');"],
    ["an imported screen", "import { screen as routed } from 'expo-router/testing-library';\nconst node = routed.getByTestId('b');"],
    ["a local's alias", "const row = screen.getByText('x');\nconst node = row!;"],
    ["a later assignment", "let node;\nnode = screen.getByText('x');"],
    ["an element of all", "const node = screen.getAllByRole('button')[1];"],
    ["the last of all", "const node = screen.getAllByRole('button').filter(Boolean).at(-1)!;"],
    ["a destructured element", "const [node] = screen.getByRole('switch').queryAll(() => true);"],
    ["a loop's element", "for (const node of screen.getAllByRole('button')) use(node);\nfor (const node of screen.getAllByRole('link'))"],
    ["a fallback", "const node = screen.queryByText('x') ?? screen.getByText('y');"],
    ["a helper's result", "const row = () => screen.getByText('x');\nconst node = row();"],
    ["an object's property", "const held = { row: screen.getByText('x') };\nconst node = held.row;"],
    ["a pushed node", "const found = [];\nfound.push(screen.getByText('x'));\nconst node = found[0];"],
    ["the JSON tree", "const node = screen.toJSON()!;"],
    ["a render result's JSON tree", "const view = await render(<A />);\nconst node = view.toJSON();"],
    ["the JSON tree from a helper's view", "const open = () => render(<A />);\nconst view = await open();\nconst node = view.toJSON();"],
    ["the screen's container", "const node = screen.container;"],
    ["a destructured container", "const { container: node } = await render(<A />);"],
    ["the screen's root", "const node = screen.root;"],
    ["a node's parent", "const node = screen.getByText('x').parent!;"],
    ["a climb", "let node = screen.getByText('x');\nwhile (node.type) node = node.parent!;"],
  ];
  /** Each way to hold anything else: a component's own props and fixtures. */
  const notRendered: [string, string][] = [
    ["typed props under another name", "const Wrap = (p: { children: string }) => {\n  const node = p;\n  return node;\n};"],
    ["a fixture", "const node = { parent: null, children: [] };"],
    ["a fixture's alias", "const fixture = { parent: null, children: [] };\nconst node = fixture;"],
    ["a fixture list's element", "const node = [{ parent: null, children: [] }][0];"],
    ["a helper's fixture", "const make = () => ({ parent: null, children: [] });\nconst node = make();"],
    ["a data API's result", "const node = api.getSession('s')!;"],
    ["another object's root and JSON", "const tree = build();\nconst node = tree.root ?? tree.container ?? tree.toJSON();"],
    ["a local named screen", "const screen = { root: { children: [] } };\nconst node = screen.root;"],
    ["a method that only looks like a query", "const node = store.getByName('x');"],
  ];
  const forms: [string, (key: string) => string][] = [
    ["dot", (key) => `node.${key}`],
    ["optional dot", (key) => `node?.${key}`],
    ["bracket", (key) => `node["${key}"]`],
    ["optional bracket", (key) => `node?.["${key}"]`],
  ];
  const reads = (held: string) =>
    forms.flatMap(([form, read]) => ["parent", "children"].map((key) => [form, key, `${held}\nuse(${read(key)});`] as const));

  describe.each(rendered)("on a rendered node held as %s", (_, held) => {
    test.each(reads(held))("flags a %s read of %s", (_form, _key, source) => {
      expect(problemsIn(screenTest, source).length).toBeGreaterThan(0);
      expect(problemsIn("src/components/a.test.tsx", source).length).toBeGreaterThan(0);
      expect(problemsIn(dataTest, source)).toEqual([]);
    });
  });
  describe.each(notRendered)("on %s", (_, held) => {
    test.each(reads(held))("lets a %s read of %s through", (_form, _key, source) => {
      expect(problemsIn(screenTest, source)).toEqual([]);
    });
    test("lets a write through", () => {
      expect(problemsIn(screenTest, held, "node.parent = other;", 'node["children"] = [];', "node.children.push(1);")).toEqual([]);
    });
  });

  const walks: [string, string][] = [
    ["a parameter of a callback", "screen.getAllByRole('button').map((node) => node.parent);"],
    ["a parameter of a predicate", "screen.container.queryAll((node) => node.children.length > 1);"],
    ["the second parameter of a reduce", "screen.getAllByRole('button').reduce((n, node) => n + node.children.length, 0);"],
    ["a parameter of a helper passed by name", "const up = (node) => node.parent;\nscreen.getAllByRole('button').map(up);"],
    ["a parameter of a called helper", "function up(node) { return node.parent; }\nup(screen.getByText('x'));"],
    ["a recursive helper", "const all = (n) => [n, ...n.children.flatMap(all)];\nall(screen.toJSON());"],
    ["a parameter typed as an instance", "const up = (node: ReactTestInstance) => node.parent;"],
    ["a parameter typed as a test instance", "const under = (node: TestInstance | null) => node?.children;"],
    ["a mapped query", "const kids = screen.getAllByRole('button').map((b) => b);\nuse(kids[0].parent);"],
    ["a chain", "const card = screen.getByRole('switch').parent?.parent;"],
    ["a count", "expect(screen.getByTestId('row').children.length).toBe(3);"],
    ["a destructured list", "const [header, list] = screen.getByTestId('screen-body').children;"],
    ["a destructured parent", "const { parent } = screen.getByText('x');\nuse(parent.children);"],
    ["a later element", "const [a, b] = [screen.getByText('a'), screen.getByText('b')];\nb.parent;"],
    ["a copy of the list", "Array.from(screen.getAllByRole('button')).map((n) => n.children);"],
    ["a function expression", "screen.getAllByRole('button').forEach(function (n) { use(n.parent); });"],
    ["a renamed query", "const { getAllByRole: all } = await render(<A />);\nall('button')[0].parent;"],
    ["an assignment of nothing yet", "let q;\nq ??= screen.getByText('x');\nq.parent;"],
  ];
  test.each(walks)("flags a walk through %s", (_, source) => {
    expect(problemsIn(screenTest, source).length).toBeGreaterThan(0);
  });

  const notWalks: [string, string][] = [
    ["a component's own children", "const Wrap = (props: { children: string }) => <View>{props.children}</View>;"],
    ["a helper only ever given fixtures", "const count = (x) => x.children.length;\ncount({ children: [] });"],
    ["a callback over fixtures", "[{ parent: 1 }].map((x) => x.parent);"],
    ["what a mapped query hands back", "const names = screen.getAllByRole('button').map((b) => b.props);\nuse(names[0].children);"],
    ["a query by role", "expect(screen.getByRole('switch', { name: 'Unilateral' })).toBeChecked();"],
    ["a shadowing parameter", "const node = screen.getByText('x');\nitems.map((node) => node.parent);"],
    ["a helper of the file's own named like render", "renderTree(data).root.children;"],
    ["a hook's result", "const { result } = await renderHook(() => useThing());\nresult.current.root.children;"],
    ["a prop of a rendered node", "screen.getByText('x').props.node.children;"],
    ["what a mapped fixture hands back", "expect(fixtures.map((f) => f.children)).toEqual([]);"],
  ];
  test.each(notWalks)("is not flagged: %s", (_, source) => {
    expect(problemsIn(screenTest, source)).toEqual([]);
  });

  test("`.props.children` is reported once, by its own rule", () => {
    expect(problemsIn(screenTest, "const n = screen.getByText('x').props.children;")).toHaveLength(1);
  });
});

describe("a native host type, as in #118 and #131", () => {
  const body = "const body = screen.getByTestId('screen-body');";
  /** Each way a test uses a host name as one; `__` stands for the literal. */
  const uses: [string, string][] = [
    ["===", "const host = body.type === __;"],
    ["!==, the literal first", "const other = __ !== body.type;"],
    ["==", "const host = body?.['type'] == __;"],
    ["a predicate", "screen.getByRole('switch').queryAll((node) => node.type === __);"],
    ["a destructured type", "const { type } = body;\nconst host = type === __;"],
    ["a type held in a local", "const kind = String(body.type);\nconst host = kind === __;"],
    ["a helper that reads the type", "const typeOf = (n) => n.type;\nconst host = typeOf(body) === __;"],
    ["a case", "switch (body.type) {\n  case __:\n    break;\n}"],
    ["includes on a list", "const host = [__, 'View'].includes(body.type);"],
    ["has on a set", "const hosts = new Set([__]);\nconst host = hosts.has(body.type);"],
    ["indexOf", "const at = ['View', __].indexOf(body.type);"],
    ["startsWith", "const host = String(body.type).startsWith(__);"],
    ["includes on the types", "const types = body.queryAll(() => true).map((n) => n.type);\nconst host = types.includes(__);"],
    ["includes on pushed types", "const types = [];\ntypes.push(body.type);\nconst host = types.includes(__);"],
    ["some over a list", "const host = [__].some((h) => h === body.type);"],
    ["a local constant", "const HOST = __;\nconst host = body.type === HOST;"],
    ["a property of a local object", "const HOSTS = { list: __ };\nconst host = body.type === HOSTS.list;"],
    ["the values of a local object", "const HOSTS = { list: __ };\nconst host = Object.values(HOSTS).includes(body.type);"],
    ["toBe", "expect(body.type).toBe(__);"],
    ["a negated matcher", "expect(body.type).not.toEqual(__);"],
    ["toContain the type", "expect([__]).toContain(body.type);"],
    ["toContain the name", "expect(body.queryAll(() => true).map((n) => n.type)).toContain(__);"],
    ["a list matcher", "expect([body.type]).toEqual(expect.arrayContaining([__]));"],
    ["toHaveProperty", "expect(body).toHaveProperty('type', __);"],
    ["toMatchObject", "expect(body).toMatchObject({ type: __ });"],
    ["toMatchObject on the JSON tree", "expect(screen.toJSON()).toMatchObject({ children: [{ type: __ }] });"],
    ["a by-type query", "screen.UNSAFE_getByType(__);"],
    ["a renderer's by-type query", "screen.root.findAllByType(__);"],
    ["a destructured callback parameter", "screen.queryAllByRole('button').some(({ type }) => type === __);"],
    ["a renamed callback parameter", "screen.getAllByRole('button').some(({ type: host }) => host === __);"],
    ["the types of destructured parameters", "screen.queryAllByRole('button').map(({ type }) => type).includes(__);"],
    ["a quoted key in a matcher", "expect(body).toMatchObject({ 'type': __ });"],
    ["a quoted key of a local object", "const HOSTS = { 'list': __ };\nconst host = body.type === HOSTS.list;"],
    ["an object that carries the type", "const type = body.type;\nexpect({ type }).toEqual({ type: __ });"],
    ["an argument of a helper", "const is = (name) => body.type === name;\nis(__);"],
    ["a loop over names", "for (const h of [__]) if (body.type === h) use(h);"],
  ];
  const literals = ['"RCTSwitch"', "'RCTScrollView'", "`RCTView`"];
  test.each(uses.flatMap(([use, source]) => literals.map((literal) => [use, literal, source] as const)))(
    "flags %s of %s",
    (_, literal, source) => {
      expect(problemsIn(screenTest, body, source.replaceAll("__", literal)).length).toBeGreaterThan(0);
      expect(problemsIn(dataTest, body, source.replaceAll("__", literal))).toEqual([]);
    },
  );

  /** The same literal as text or data, which no rendered node's type is compared with. */
  const text: [string, string][] = [
    ["rendered text and its query", "await render(<Text>RCTSwitch</Text>);\nexpect(screen.getByText(__)).toBeVisible();"],
    ["a matcher for text content", "expect(body).toHaveTextContent(__);"],
    ["a text query's result", "expect(screen.queryByText(__)).toBeNull();"],
    ["a test id query", "expect(screen.getByTestId(__)).toBeVisible();"],
    ["a test title", "test(__, () => {});"],
    ["a describe title", "describe(__, () => {});"],
    ["a JSX test id", "render(<View testID={__} />);"],
    ["a fixture field", "const fixture = { type: __, name: __ };"],
    ["a fixture's type compared", "const fixture = { type: read() };\nexpect(fixture.type).toBe(__);"],
    ["an expected fixture", "expect(api.getSession('s')).toMatchObject({ type: __ });"],
    ["a type literal", "type Host = typeof __ | 'x';\nconst a: Record<'RCTView', number> = make();"],
    ["a bracket key", "const count = counts[__];"],
    ["a string comparison", "const same = label === __;"],
    ["a list of labels", "expect(['a', __]).toContain(label);"],
    ["a rendered node's text", "expect(body.props.accessibilityLabel).toBe(__);"],
  ];
  test.each(text.flatMap(([context, source]) => literals.map((literal) => [context, literal, source] as const)))(
    "lets %s holding %s through",
    (_, literal, source) => {
      expect(problemsIn(screenTest, body, source.replaceAll("__", literal))).toEqual([]);
    },
  );
});

describe("workflow step trail, as in #90", () => {
  const trails: [string, string][] = [
    ["a local", 'expect(steps).not.toContain("ready");'],
    ["a property", 'expect(run.steps).toEqual(["a"]);'],
    ["a nested property", "expect(result.run.steps).toHaveLength(2);"],
    ["a length", "expect(steps.length).toBe(2);"],
    ["a method on the trail", 'expect(steps.some((s) => s.startsWith("start-"))).toBe(false);'],
    ["an element", 'expect(steps[0]).toBe("ready");'],
    ["a mapped property", "expect(result.steps.map((s) => s.name)).toEqual([]);"],
    ["a bracket property", "expect(result['steps']).toEqual([]);"],
    ["an awaited call", "expect((await run()).steps).toEqual([]);"],
  ];
  test.each(trails)("is flagged in a factory test: %s", (_, source) => {
    expect(problemsIn(factoryTest, source)).toHaveLength(1);
  });
  test.each(trails)("is flagged in a nested factory test, TS and TSX: %s", (_, source) => {
    for (const path of [
      "factory/scripts/lib/a.test.ts",
      "factory/scripts/lib/deep/a.test.ts",
      "factory/scripts/a.test.tsx",
      "factory/scripts/lib/a.test.tsx",
    ]) {
      expect(problemsIn(path, source)).toHaveLength(1);
    }
  });
  test("asserting what a run produced is fine", () => {
    expect(
      problemsIn(
        factoryTest,
        'expect(brief).toContain("Resume");',
        "expect(stepCount).toBe(1);",
        "expect(nextSteps).toEqual([]);",
        "expect(steps2).toEqual([]);",
      ),
    ).toEqual([]);
  });
  test("a trail that is only passed around, not asserted on, is fine", () => {
    expect(problemsIn(factoryTest, "const steps: string[] = [];", "run({ steps });", "steps.push('a');")).toEqual([]);
  });
});

describe("workflow step trail read through the fake runner, as in #90 and #97", () => {
  // A hand-written stand-in for T3 like the ones in this folder: it records the name of everything the workflow asks for.
  const fake = [
    "const registry: unknown[] = [];",
    "class World {",
    "  events: Event[] = [];",
    "  find(name: string) { return this.events.find((e) => e.name === name); }",
    "  brief(name: string) { const event = this.find(name); return event!.brief; }",
    "  has = (name: string) => this.events.some((e) => e.name === name);",
    "  get checks() { return this.events.filter((e) => e.name.startsWith('inventory-check-')); }",
    "  get mergeQuestion() { return this.events.find((e) => e.kind === 'ask')!.title!; }",
    "}",
    "let seen: string[] = [];",
    "const asked = (w: World) => w.events.filter((e) => e.kind === 'ask');",
    "const T3Fake = {",
    "  workflow: (name: string, body: unknown) => { registry.push({ name, body }); },",
    "  step: (name: string) => { seen.push(name); world.events.push({ kind: 'step', name }); },",
    "  agent: (name: string, o: { brief: string }) => { world.events.push({ kind: 'agent', name, brief: o.brief }); },",
    "};",
    "globalThis.T3 = T3Fake;",
  ];
  const inFake = (source: string) => problemsIn("factory/scripts/rework.test.ts", ...fake, source);

  const asserted: [string, string][] = [
    ["a presence helper", 'expect(w.has("review-2")).toBe(false);'],
    ["a negated presence helper", 'expect(!w.has("review-2")).toBe(true);'],
    ["a helper that finds an entry", 'expect(w.find("review-2")).toBeUndefined();'],
    ["a getter that filters the record", "expect(w.checks).toHaveLength(2);"],
    ["the record under another name", 'expect(seen).toContain("ready");'],
    ["a search of the record", 'expect(w.events.some((e) => e.name === "sync-and-deploy")).toBe(true);'],
    ["the names in order", 'expect(w.events.map((e) => e.name)).toEqual(["a", "b"]);'],
    ["the names in order, destructured", 'expect(w.events.map(({ name }) => name)).toEqual(["a"]);'],
    ["the kinds in order", 'expect(w.events.map((e) => e.kind).join()).toBe("agent");'],
    ["a local", "const checked = seen.some((n) => n.startsWith('x'));\nexpect({ checked }).toEqual({ checked: true });"],
    ["a local two steps away", "const asks = w.events.filter((e) => e.kind === 'ask');\nconst n = asks.length;\nexpect(n).toBe(1);"],
    ["an entry's position", "expect(w.events.indexOf(a) < w.events.indexOf(b)).toBe(true);"],
    ["a function over the record", "expect(asked(w)).toHaveLength(1);"],
    ["a set of the names", 'expect(new Set(seen).has("ready")).toBe(true);'],
    ["each entry of a loop", "for (const e of w.events) expect(e.name).not.toBe('merge');"],
    ["a copy of the record", "expect([...seen]).toEqual([]);"],
  ];
  test.each(asserted)("flags %s", (_, source) => {
    expect(inFake(source)).toHaveLength(1);
  });

  const outputs: [string, string][] = [
    ["the brief an agent got", 'expect(w.brief("review-2")).toContain("verify");'],
    ["a question's title", 'expect(w.mergeQuestion).not.toContain("inventory");'],
    ["an entry's data", "const asks = asked(w);\nexpect(asks[0].title).toContain('risk unrated');"],
    ["what each entry carried", "expect(w.events.map((e) => e.brief)).toContain('b');"],
    ["what a filtered entry carried", "expect(w.checks[0].echoed).toContain('--round 1');"],
    ["the run's result", "expect(result).toEqual({ merged: 'human' });"],
    ["the registry of workflows", "expect(registry.some((r) => r.name === 'tt-review')).toBe(true);"],
    ["a collection method with a callback", "expect(registry.find((r) => r.version === 9)).toBeDefined();"],
  ];
  test.each(outputs)("lets %s through", (_, source) => {
    expect(inFake(source)).toEqual([]);
  });

  test("a list of names in a test that does not stand in for T3 is not a trail", () => {
    const files = ["const found: string[] = [];", "const add = (name: string) => found.push(name);", "expect(found).toEqual(['a']);"];
    expect(problemsIn("factory/scripts/rework.test.ts", ...files)).toEqual([]);
  });
});

describe("scope: one definition for every rule", () => {
  const roots = ["src", "tests", "factory/scripts", "docs", "scripts", "app", "factory", "src2", "other/src", "factory/scripts2"];
  const shapes = (root: string) => [
    `${root}/a.test.ts`,
    `${root}/a.test.tsx`,
    `${root}/n/a.test.ts`,
    `${root}/n/m/a.test.tsx`,
    `${root}/a.ts`,
    `${root}/a.tsx`,
    `${root}/a.spec.ts`,
    `${root}/a.test.js`,
    `${root}/a.test.ts.bak`,
    `${root}/test.ts`,
  ];
  const probes = {
    table: "expect(db.select().from(t)).toEqual([]);",
    children: "const n = e.props.children;",
    steps: "expect(steps).toEqual([]);",
  };
  const expected = (path: string) => {
    const isTest = /\.test\.tsx?$/.test(path);
    const area = /^(src|tests)\//.test(path) ? "app" : path.startsWith("factory/scripts/") ? "factory" : "none";
    return {
      table: isTest && area === "app",
      children: isTest && area === "app" && path.endsWith(".tsx"),
      steps: isTest && area === "factory",
    };
  };
  const cases = roots.flatMap((root) => shapes(root));
  test.each(cases)("%s", (path) => {
    const want = expected(path);
    expect(problemsIn(path, probes.table).length > 0).toBe(want.table);
    expect(problemsIn(path, probes.children).length > 0).toBe(want.children);
    expect(problemsIn(path, probes.steps).length > 0).toBe(want.steps);
    expect(isTestFile(path)).toBe(/^(src|tests|factory\/scripts)\//.test(path) && /\.test\.tsx?$/.test(path));
    expect(scopeOf(path) !== null).toBe(isTestFile(path));
  });
  test("a probe in a TSX file is parsed as TSX", () => {
    expect(problemsIn("tests/a.test.tsx", "const x = <Text>{e.props.children}</Text>;")).toHaveLength(1);
  });
});

describe("names the file and line, and the way out", () => {
  test("reports file:line, the data API and the escape hatch", () => {
    const [problem] = problemsIn(dataTest, "const a = 1;", "expect(db.select().from(t)).toEqual([]);");
    expect(problem).toContain("src/data/sessions.test.ts:2 ");
    expect(problem).toContain("api.getSession");
    expect(problem).toContain("internals-ok");
  });
  test("a read split over lines is reported at the line of its select", () => {
    const [problem] = problemsIn(dataTest, "const rows = await db", "  .select()", "  .from(t);");
    expect(problem).toContain("sessions.test.ts:2 ");
  });
  test("one site is reported once", () => {
    expect(problemsIn(dataTest, "const r = db.all(sql`SELECT * FROM sqlite_master`);")).toHaveLength(1);
    expect(problemsIn(dataTest, "const r = db.select().from(sqlite_master);")).toHaveLength(1);
    expect(problemsIn(dataTest, "const r = db.select().from(a);", "const q = db.select().from(b);")).toHaveLength(2);
  });
});

describe("escape hatches", () => {
  const read = "expect(db.all(sql`SELECT id FROM seed`)).toEqual([]);";
  test("`// internals-ok: <reason>` on the line above or the same line lets one site through", () => {
    expect(problemsIn("src/data/a.test.ts", "// internals-ok: the migration test reads a table the API never exposes", read)).toEqual([]);
    expect(problemsIn("src/data/a.test.ts", `${read} // internals-ok: seed table`)).toEqual([]);
  });
  test("a marker without a reason, or two lines up, does not", () => {
    expect(problemsIn("src/data/a.test.ts", "// internals-ok:", read)).toHaveLength(1);
    expect(problemsIn("src/data/a.test.ts", "// internals-ok: reason", "const x = 1;", read)).toHaveLength(1);
  });
  test("the same text inside a string is not a marker", () => {
    expect(problemsIn("src/data/a.test.ts", "const m = '// internals-ok: reason';", read)).toHaveLength(1);
    expect(problemsIn("src/data/a.test.ts", `${read} const m = '// internals-ok: reason';`)).toHaveLength(1);
  });
  test("the same text inside a block comment or JSX text is not a marker", () => {
    expect(problemsIn("src/data/a.test.ts", "/* // internals-ok: reason */", read)).toHaveLength(1);
    expect(
      problemsIn("tests/a.test.tsx", "render(<Text>", "// internals-ok: reason", "</Text>);", "const n = e.props.children;"),
    ).toHaveLength(1);
  });
  test("a marker covers the rules of every area", () => {
    expect(problemsIn("tests/a.test.tsx", "// internals-ok: legacy", "const n = e.props.children;")).toEqual([]);
    expect(problemsIn("factory/scripts/lib/a.test.ts", "// internals-ok: legacy", "expect(steps).toEqual([]);")).toEqual([]);
  });
  test("an allowlisted legacy file passes only with a reason", () => {
    const files = [{ path: "tests/old.test.tsx", text: () => "const n = e.props.children;" }];
    expect(checkTestInternals(files, { testInternalsAllowlist: [{ path: "tests/old.test.tsx", reason: "legacy" }] })).toEqual([]);
    expect(checkTestInternals(files, { testInternalsAllowlist: [{ path: "tests/old.test.tsx", reason: " " }] }).length).toBeGreaterThan(1);
  });
});
