/**
 * `CODING_STANDARDS.md` says tests go through a module's public interface and never assert on internals. Six PRs in a row
 * (#83, #84, #86, #89, #90, #91) reached review with the same blocking finding, so the shapes it keeps taking are checked here,
 * by `repo-guards.ts` as part of `bun run check`.
 *
 * The check reads each test file with the TypeScript parser, so it decides from the program's own syntax tree and not from text:
 * a comment, a test title or a fixture string that merely contains a pattern is never flagged. The first version of this guard
 * matched how each assertion was spelled, and the next PR spelled it differently (`w.has("review-2")` in #97), so the rules
 * follow a value back to where it came from, through the file's own locals and helpers. Four rules:
 *
 * - raw table or schema read: `.from(…)` on a `.select(…)` / `.selectDistinct(…)` query, chained or held in a local; `$count`;
 *   `findMany` / `findFirst` on a `<x>.query.<table>`; the identifier `sqlite_master` or `sqlite_schema`; and SQL handed to the
 *   database, written at the call or held in a local: `all`, `get`, `values` or `execute` with a `sql` tagged template or
 *   `sql.raw(…)`, and the SQLite driver's `getAllSync`, `getFirstSync`, `getEachSync` (and `…Async`) with a string, unless that SQL
 *   starts with a write keyword; `prepare`, `query` or `exec` (and `…Sync`, `…Async`) with SQL that starts `SELECT`, `WITH … AS (`
 *   or reads a `PRAGMA` (`cache.get("SELECT …")` on a `Map` is not SQL). The write keywords are `INSERT`, `UPDATE`, `DELETE`,
 *   `REPLACE`, `CREATE`, `DROP`, `ALTER`, `BEGIN`, `COMMIT` and `ROLLBACK`; `INSERT … SELECT … FROM`, `INSERT … RETURNING` and
 *   `db.run(…)` are seeding, so they pass. A read through `db.get("SELECT …")` with a plain string is outside the rule.
 * - host-node `.props.children`: `x.props.children`, `x.props?.children`, `x.props["children"]` and `const { children } = x.props`.
 * - rendered tree walked by hand (#118, #131): `x.parent`, `x.children` (not a component's own `props.children`) and a string that
 *   is a native host type name (`"RCTScrollView"`, `"RCTSwitch"`).
 * - workflow step trail: `expect(<expression>)` where the expression reads a name `steps`, or, in a test that stands in for T3,
 *   reads what its fake recorded: any list a step's `name` is pushed into, and the locals, methods, getters and functions that
 *   hand back its entries, their names, count or order. What an entry carried (`.brief`, `.title`, `.data`) is not the trail.
 *
 * Seeding is not asserting; what is flagged is *reading* the database or a host node back. A site that really must (a migration
 * test reading a table the data API never exposes) says why on the line above or the same line: `// internals-ok: <reason>` (a real
 * `//` comment; the same text in a string does nothing). A whole legacy file goes in `testInternalsAllowlist` in
 * `factory/repo-guards.json`, with a reason.
 *
 * Outside the rules, on purpose: SQL or a query built by a helper function, SQL in a `let` assigned later, a record kept in another
 * module or fed a name the fake does not call `name`, `parent` or `children` destructured out of a node, and every other kind
 * of internal assertion (private functions, mock call order, hidden state), which review still judges.
 */
import ts from "typescript";

export type TestInternalsAllowlist = { testInternalsAllowlist?: { path: string; reason: string }[] };
export type TestFile = { path: string; text: () => string };

/** Where a test file sits: one definition, shared by `isTestFile` and every rule. */
type Scope = { area: "src" | "tests" | "factory/scripts"; tsx: boolean };

/** `*.test.ts` / `*.test.tsx` at any depth under `src/`, `tests/` or `factory/scripts/`; `null` for any other path. */
export const scopeOf = (file: string): Scope | null => {
  const m = /^(src|tests|factory\/scripts)\/(?:.*\/)?[^/]+\.test\.(tsx?)$/.exec(file);
  return m ? { area: m[1] as Scope["area"], tsx: m[2] === "tsx" } : null;
};

export const isTestFile = (file: string): boolean => scopeOf(file) !== null;

type Rule = { name: string; appliesTo: (scope: Scope) => boolean; instead: string; find: (sf: ts.SourceFile) => ts.Node[] };

const SELECTS = new Set(["select", "selectDistinct"]);
/** Row-returning calls that take SQL built with `sql` (Drizzle's `db.all(sql\`…\`)`) or `sql.raw(…)`. */
const DRIZZLE_READERS = new Set(["all", "get", "values", "execute"]);
/** Row-returning calls of the SQLite driver, which take SQL as a plain string or template literal. */
const DRIVER_READERS = new Set(["getAllSync", "getFirstSync", "getEachSync", "getAllAsync", "getFirstAsync", "getEachAsync"]);
const WRITES = new Set(["INSERT", "UPDATE", "DELETE", "REPLACE", "CREATE", "DROP", "ALTER", "BEGIN", "COMMIT", "ROLLBACK"]);
const SCHEMA_TABLES = new Set(["sqlite_master", "sqlite_schema"]);
/** Driver calls that compile or run SQL text and are also ordinary method names, so only SQL that plainly reads counts. */
const PREPARERS = new Set(["prepare", "prepareSync", "prepareAsync", "query", "exec", "execSync", "execAsync"]);
const RELATIONAL_READS = new Set(["findMany", "findFirst"]);
const READ_SQL = /^(?:SELECT\b|WITH\s+(?:RECURSIVE\s+)?[\w"]+\s*(?:\([^)]*\)\s*)?AS\s*\(|PRAGMA\s+[\w.]+\s*(?:\(|;?\s*$))/i;

/** What a name was declared as, found by walking out through the enclosing scopes. A parameter has none of these. */
type Binding = { value?: ts.Expression; key?: string; elementOf?: ts.Expression; fn?: ts.FunctionDeclaration };

const bound = (name: ts.BindingName, text: string): boolean =>
  ts.isIdentifier(name) ? name.text === text : name.elements.some((e) => ts.isBindingElement(e) && bound(e.name, text));

const declared = (d: ts.VariableDeclaration, text: string): Binding => {
  if (ts.isIdentifier(d.name)) return { value: d.initializer };
  if (ts.isArrayBindingPattern(d.name)) return { elementOf: d.initializer };
  const element = d.name.elements.find((e) => bound(e.name, text))!;
  const key = element.propertyName ?? element.name;
  return { value: d.initializer, key: ts.isIdentifier(key) || ts.isStringLiteralLike(key) ? key.text : "" };
};

const bindingOf = (use: ts.Identifier): Binding | undefined => {
  const { text } = use;
  for (let scope: ts.Node | undefined = use.parent; scope; scope = scope.parent) {
    if (ts.isFunctionLike(scope) && scope.parameters.some((p) => bound(p.name, text))) return {};
    if ((ts.isForOfStatement(scope) || ts.isForStatement(scope)) && scope.initializer && ts.isVariableDeclarationList(scope.initializer)) {
      const d = scope.initializer.declarations.find((v) => bound(v.name, text));
      if (d) return ts.isForOfStatement(scope) ? { elementOf: scope.expression } : declared(d, text);
    }
    if (ts.isBlock(scope) || ts.isSourceFile(scope) || ts.isCaseOrDefaultClause(scope)) {
      for (const statement of scope.statements) {
        if (ts.isFunctionDeclaration(statement) && statement.name?.text === text) return { fn: statement };
        if (!ts.isVariableStatement(statement)) continue;
        const d = statement.declarationList.declarations.find((v) => bound(v.name, text));
        if (d) return declared(d, text);
      }
    }
  }
  return undefined;
};

const unwrap = (e: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(e) ||
  ts.isNonNullExpression(e) ||
  ts.isAwaitExpression(e) ||
  ts.isAsExpression(e) ||
  ts.isSatisfiesExpression(e)
    ? unwrap(e.expression)
    : e;

/** `e` itself or, through any chain of locals, the expression the local it names was set to. */
const valueOf = (e: ts.Expression, seen = new Set<ts.Expression>()): ts.Expression => {
  const bare = unwrap(e);
  if (!ts.isIdentifier(bare)) return bare;
  const binding = bindingOf(bare);
  if (!binding?.value || binding.key !== undefined || seen.has(binding.value)) return bare;
  seen.add(binding.value);
  return valueOf(binding.value, seen);
};

const literalText = (arg: ts.Expression): string | undefined => {
  if (ts.isStringLiteralLike(arg)) return arg.text;
  if (ts.isTemplateExpression(arg)) return arg.head.text + arg.templateSpans.map((s) => `?${s.literal.text}`).join("");
  return undefined;
};

/** The static text of an SQL argument (interpolations become `?`), or `undefined` when the argument is not SQL. */
const sqlText = (arg: ts.Expression | undefined, plainStringsAreSql: boolean): string | undefined => {
  if (!arg) return undefined;
  if (ts.isTaggedTemplateExpression(arg)) {
    const tag = ts.isPropertyAccessExpression(arg.tag) ? arg.tag.name.text : ts.isIdentifier(arg.tag) ? arg.tag.text : "";
    return tag === "sql" ? (ts.isNoSubstitutionTemplateLiteral(arg.template) ? arg.template.text : literalText(arg.template)) : undefined;
  }
  if (ts.isCallExpression(arg) && ts.isPropertyAccessExpression(arg.expression) && ts.isIdentifier(arg.expression.expression)) {
    const { expression: receiver, name } = arg.expression;
    const inner = arg.arguments[0];
    return receiver.text === "sql" && name.text === "raw" && inner ? literalText(inner) : undefined;
  }
  return plainStringsAreSql ? literalText(arg) : undefined;
};

const withoutLeadingComments = (sql: string): string => sql.replace(/^(?:\s|--[^\n]*\n?|\/\*[\s\S]*?\*\/)*/, "");
const leadingKeyword = (sql: string): string => /^[A-Za-z_]*/.exec(withoutLeadingComments(sql))![0].toUpperCase();

const rawTableRead = (sf: ts.SourceFile): ts.Node[] => {
  const hits: ts.Node[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isIdentifier(n) && SCHEMA_TABLES.has(n.text)) hits.push(n);
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const { name, expression: receiver } = n.expression;
      const arg = n.arguments[0] && valueOf(n.arguments[0]);
      if (name.text === "from") {
        const query = valueOf(receiver);
        if (ts.isCallExpression(query) && ts.isPropertyAccessExpression(query.expression) && SELECTS.has(query.expression.name.text)) {
          hits.push(query.expression.name);
        }
      } else if (name.text === "$count") {
        hits.push(name);
      } else if (RELATIONAL_READS.has(name.text)) {
        const table = valueOf(receiver);
        const query = ts.isPropertyAccessExpression(table) ? valueOf(table.expression) : undefined;
        if (query && ts.isPropertyAccessExpression(query) && query.name.text === "query") hits.push(name);
      } else if (DRIZZLE_READERS.has(name.text) || DRIVER_READERS.has(name.text)) {
        const sql = sqlText(arg, DRIVER_READERS.has(name.text));
        if (sql !== undefined && !WRITES.has(leadingKeyword(sql))) hits.push(name);
      } else if (PREPARERS.has(name.text)) {
        const sql = sqlText(arg, true);
        if (sql !== undefined && READ_SQL.test(withoutLeadingComments(sql))) hits.push(name);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
};

const isProps = (e: ts.Expression) =>
  (ts.isPropertyAccessExpression(e) && e.name.text === "props") ||
  (ts.isElementAccessExpression(e) && ts.isStringLiteralLike(e.argumentExpression) && e.argumentExpression.text === "props");

const hostChildren = (sf: ts.SourceFile): ts.Node[] => {
  const hits: ts.Node[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isPropertyAccessExpression(n) && n.name.text === "children" && isProps(n.expression)) hits.push(n.name);
    if (
      ts.isElementAccessExpression(n) &&
      ts.isStringLiteralLike(n.argumentExpression) &&
      n.argumentExpression.text === "children" &&
      isProps(n.expression)
    ) {
      hits.push(n.argumentExpression);
    }
    if (ts.isVariableDeclaration(n) && ts.isObjectBindingPattern(n.name) && n.initializer && isProps(n.initializer)) {
      for (const el of n.name.elements) {
        const key = el.propertyName ?? el.name;
        if ((ts.isIdentifier(key) || ts.isStringLiteralLike(key)) && key.text === "children") hits.push(el);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
};

/** Whether `e` reads a name `steps` anywhere along its access chain (`steps`, `run.steps`, `a.b.steps.map(…)`, `steps[0]`). */
const readsSteps = (e: ts.Expression): boolean => {
  let cur: ts.Expression = e;
  for (;;) {
    if (ts.isIdentifier(cur)) return cur.text === "steps";
    if (ts.isPropertyAccessExpression(cur)) {
      if (cur.name.text === "steps") return true;
      cur = cur.expression;
    } else if (ts.isElementAccessExpression(cur)) {
      if (ts.isStringLiteralLike(cur.argumentExpression) && cur.argumentExpression.text === "steps") return true;
      cur = cur.expression;
    } else if (ts.isCallExpression(cur) || ts.isNonNullExpression(cur) || ts.isParenthesizedExpression(cur) || ts.isAwaitExpression(cur)) {
      cur = cur.expression;
    } else return false;
  }
};

/** Properties of a record, or of one of its entries, that still say which steps ran. Any other property is what a step carried. */
const NAMES_STEPS = new Set(["name", "kind", "length", "size"]);
/** Collection methods whose result still says which steps ran, or how many, or in what order. */
const KEEPS = new Set(
  "filter find findLast findIndex findLastIndex indexOf includes has some every slice at join concat sort toSorted reverse flat entries keys values".split(
    " ",
  ),
);
const MAPS = new Set(["map", "flatMap", "reduce"]);
const WRAPS = new Set(["Set", "Array", "Boolean", "String"]);

type Fn = ts.FunctionLikeDeclaration;
const isFn = (n: ts.Node): n is ts.ArrowFunction | ts.FunctionExpression => ts.isArrowFunction(n) || ts.isFunctionExpression(n);
const every = (root: ts.Node, visit: (n: ts.Node) => void) => {
  visit(root);
  ts.forEachChild(root, (child) => every(child, visit));
};

/**
 * The lists in which a test's stand-in for T3 records the name of each step, agent or question it is asked for, under whatever
 * name the test gives them. Only a file that assigns `<x>.T3` stands in for T3, and its `workflow` stand-in's registry of
 * workflow names is not a record of a run.
 */
const trailRecords = (sf: ts.SourceFile): Set<string> => {
  let standsIn = false;
  const records = new Set<string>();
  const isName = (e: ts.Expression) => ts.isIdentifier(e) && e.text === "name";
  const carriesName = (e: ts.Expression) =>
    isName(e) ||
    (ts.isObjectLiteralExpression(e) &&
      e.properties.some(
        (p) => (ts.isShorthandPropertyAssignment(p) && p.name.text === "name") || (ts.isPropertyAssignment(p) && isName(p.initializer)),
      ));
  const registers = (n: ts.Node): boolean =>
    (ts.isPropertyAssignment(n) && n.name.getText(sf) === "workflow") || (n.parent !== undefined && registers(n.parent));
  every(sf, (n) => {
    if (ts.isBinaryExpression(n) && ts.isPropertyAccessExpression(n.left) && n.left.name.text === "T3") standsIn = true;
    if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression)) return;
    const { name, expression: list } = n.expression;
    if (name.text !== "push" || !n.arguments.some(carriesName) || registers(n)) return;
    if (ts.isIdentifier(list)) records.add(list.text);
    if (ts.isPropertyAccessExpression(list)) records.add(list.name.text);
  });
  return standsIn ? records : new Set();
};

/** Whether the value of an expression still says which steps ran: it is a record, or something derived from one. */
const trailReader = (sf: ts.SourceFile): ((e: ts.Expression) => boolean) => {
  const records = trailRecords(sf);
  if (records.size === 0) return () => false;
  /** Methods, getters and function properties of the file that hand back part of a record (`w.has`, `w.checks`). */
  const helpers = new Set<string>();
  const seen = new Set<ts.Node>();

  const once = (node: ts.Node, read: () => boolean): boolean => {
    if (seen.has(node)) return false;
    seen.add(node);
    const result = read();
    seen.delete(node);
    return result;
  };
  const returns = (fn: Fn, entries: ReadonlySet<string>): boolean => {
    const { body } = fn;
    if (!body) return false;
    if (!ts.isBlock(body)) return reads(body, entries);
    const returned = (n: ts.Node): boolean =>
      ts.isReturnStatement(n)
        ? n.expression !== undefined && reads(n.expression, entries)
        : !ts.isFunctionLike(n) && (ts.forEachChild(n, (child) => returned(child) || undefined) ?? false);
    return returned(body);
  };
  /** Whether a `map` callback over a record hands back the entry or its name, not something the entry carried. */
  const mapsToSteps = (callback: ts.Expression | undefined, accumulates: boolean): boolean => {
    if (!callback || !isFn(callback)) return true;
    const entry = callback.parameters[accumulates ? 1 : 0]?.name;
    if (!entry) return false;
    const entries = new Set<string>();
    if (ts.isIdentifier(entry)) entries.add(entry.text);
    else {
      for (const el of entry.elements) {
        if (ts.isBindingElement(el) && ts.isIdentifier(el.name) && NAMES_STEPS.has((el.propertyName ?? el.name).getText(sf))) {
          entries.add(el.name.text);
        }
      }
    }
    return returns(callback, entries);
  };
  const property = (name: string, of: ts.Expression, entries: ReadonlySet<string>): boolean =>
    records.has(name) || helpers.has(name) || (NAMES_STEPS.has(name) && reads(of, entries));

  const reads = (expression: ts.Expression, entries: ReadonlySet<string> = new Set()): boolean => {
    const e = unwrap(expression);
    const any = (...parts: ts.Expression[]) => parts.some((part) => reads(part, entries));
    if (ts.isIdentifier(e)) {
      if (entries.has(e.text) || records.has(e.text)) return true;
      const binding = bindingOf(e);
      const source = binding?.elementOf ?? binding?.value;
      if (!source) return false;
      return once(source, () => (binding?.key === undefined ? reads(source, entries) : property(binding.key, source, entries)));
    }
    if (ts.isPropertyAccessExpression(e)) return property(e.name.text, e.expression, entries);
    if (ts.isElementAccessExpression(e)) {
      const key = e.argumentExpression;
      return ts.isStringLiteralLike(key) ? property(key.text, e.expression, entries) : any(e.expression);
    }
    if (ts.isCallExpression(e)) {
      if (ts.isPropertyAccessExpression(e.expression)) {
        const { name, expression: receiver } = e.expression;
        const first = e.arguments[0];
        // A helper named like a collection method (`w.has("review-2")`) is told apart by taking no callback.
        if (helpers.has(name.text) && !(first && isFn(first))) return true;
        if (MAPS.has(name.text)) return any(receiver) && mapsToSteps(first, name.text === "reduce");
        if (KEEPS.has(name.text)) return any(receiver);
        return ts.isIdentifier(receiver) && receiver.text === "Array" && name.text === "from" && any(...e.arguments);
      }
      if (!ts.isIdentifier(e.expression)) return false;
      if (WRAPS.has(e.expression.text)) return any(...e.arguments);
      const binding = bindingOf(e.expression);
      const fn = binding?.fn ?? (binding?.value && isFn(binding.value) ? binding.value : undefined);
      return fn !== undefined && once(fn, () => returns(fn, new Set()));
    }
    if (ts.isNewExpression(e)) return ts.isIdentifier(e.expression) && WRAPS.has(e.expression.text) && any(...(e.arguments ?? []));
    if (ts.isBinaryExpression(e)) return any(e.left, e.right);
    if (ts.isPrefixUnaryExpression(e)) return any(e.operand);
    if (ts.isConditionalExpression(e)) return any(e.condition, e.whenTrue, e.whenFalse);
    if (ts.isTemplateExpression(e)) return any(...e.templateSpans.map((span) => span.expression));
    if (ts.isArrayLiteralExpression(e)) return any(...e.elements);
    if (ts.isSpreadElement(e)) return any(e.expression);
    if (ts.isObjectLiteralExpression(e)) {
      return e.properties.some((p) =>
        ts.isShorthandPropertyAssignment(p)
          ? reads(p.name, entries)
          : ts.isPropertyAssignment(p)
            ? any(p.initializer)
            : ts.isSpreadAssignment(p) && any(p.expression),
      );
    }
    return false;
  };

  const members: [string, Fn][] = [];
  every(sf, (n) => {
    if ((ts.isMethodDeclaration(n) || ts.isGetAccessorDeclaration(n)) && ts.isIdentifier(n.name)) members.push([n.name.text, n]);
    if ((ts.isPropertyDeclaration(n) || ts.isPropertyAssignment(n)) && ts.isIdentifier(n.name) && n.initializer && isFn(n.initializer)) {
      members.push([n.name.text, n.initializer]);
    }
  });
  for (let found = -1; found !== helpers.size;) {
    found = helpers.size;
    for (const [name, fn] of members) if (!helpers.has(name) && returns(fn, new Set())) helpers.add(name);
  }
  return (e) => reads(e);
};

/** A native host type name: which host component draws something is the renderer's business, not the screen's. */
const HOST_TYPE = /^RCT[A-Z]\w*$/;

/** The rendered tree walked by hand, or a host component asked for by name. `.props.children` is `hostChildren`'s. */
const hostTree = (sf: ts.SourceFile): ts.Node[] => {
  const hits: ts.Node[] = [];
  const walk = (receiver: ts.Expression, key: ts.MemberName | ts.StringLiteralLike) => {
    const own = key.text === "children" && (isProps(receiver) || (ts.isIdentifier(receiver) && receiver.text === "props"));
    if ((key.text === "parent" || key.text === "children") && !own) hits.push(key);
  };
  every(sf, (n) => {
    if (ts.isStringLiteralLike(n) && HOST_TYPE.test(n.text)) hits.push(n);
    if (ts.isPropertyAccessExpression(n)) walk(n.expression, n.name);
    if (ts.isElementAccessExpression(n) && ts.isStringLiteralLike(n.argumentExpression)) walk(n.expression, n.argumentExpression);
  });
  return hits;
};

const stepTrail = (sf: ts.SourceFile): ts.Node[] => {
  const onTrail = trailReader(sf);
  const hits: ts.Node[] = [];
  every(sf, (n) => {
    if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression) || n.expression.text !== "expect") return;
    const subject = n.arguments[0];
    if (subject && (readsSteps(subject) || onTrail(subject))) hits.push(n.expression);
  });
  return hits;
};

const RULES: Rule[] = [
  {
    name: "raw table or schema read",
    appliesTo: (s) => s.area === "src" || s.area === "tests",
    find: rawTableRead,
    instead: "assert through the data API (`api.getSession(...)`, `api.list...`), not the tables behind it",
  },
  {
    name: "host-node `.props.children`",
    appliesTo: (s) => (s.area === "src" || s.area === "tests") && s.tsx,
    find: hostChildren,
    instead: "assert rendered text with `toHaveTextContent` or a text query, so wrapping the same text in another `Text` still passes",
  },
  {
    name: "rendered tree walked by hand",
    appliesTo: (s) => (s.area === "src" || s.area === "tests") && s.tsx,
    find: hostTree,
    instead: "assert what the user finds (a role, label, text or testID), so another tree that renders the same screen still passes",
  },
  {
    name: "workflow step trail",
    appliesTo: (s) => s.area === "factory/scripts",
    find: stepTrail,
    instead:
      "assert what left the run (the brief an agent got, the command it ran, the question's title and data, its result), kept by the fake in a list of its own that records no step name",
  },
];

const MARKER = /^\/\/\s*internals-ok:\s*\S/;

/** The 0-based lines that carry a real `// internals-ok: <reason>` comment (not the same text inside a string or JSX text). */
const markerLines = (sf: ts.SourceFile): Set<number> => {
  const text = sf.text;
  const lines = new Set<number>();
  const seen = new Set<number>();
  const take = (ranges: ts.CommentRange[] | undefined) => {
    for (const r of ranges ?? []) {
      if (seen.has(r.pos)) continue;
      seen.add(r.pos);
      if (r.kind === ts.SyntaxKind.SingleLineCommentTrivia && MARKER.test(text.slice(r.pos, r.end))) {
        lines.add(sf.getLineAndCharacterOfPosition(r.pos).line);
      }
    }
  };
  const inJsx = (n: ts.Node) =>
    n.parent !== undefined && n.parent.kind >= ts.SyntaxKind.JsxElement && n.parent.kind <= ts.SyntaxKind.JsxExpression;
  const visit = (n: ts.Node) => {
    if (n.kind !== ts.SyntaxKind.JsxText) take(ts.getLeadingCommentRanges(text, n.pos));
    if (!inJsx(n) && n.kind !== ts.SyntaxKind.JsxText) take(ts.getTrailingCommentRanges(text, n.end));
    ts.forEachChild(n, visit);
  };
  visit(sf);
  take(ts.getTrailingCommentRanges(text, sf.end));
  return lines;
};

export const checkTestInternals = (files: TestFile[], allowlist: TestInternalsAllowlist = {}): string[] => {
  const problems: string[] = [];
  const legacy = new Map((allowlist.testInternalsAllowlist ?? []).map((e) => [e.path, e.reason]));
  for (const [file, reason] of legacy) if (!reason.trim()) problems.push(`test-internals allowlist entry ${file} needs a reason`);
  for (const f of files) {
    const file = f.path;
    const scope = scopeOf(file);
    if (!scope || legacy.get(file)?.trim()) continue;
    const rules = RULES.filter((r) => r.appliesTo(scope));
    if (rules.length === 0) continue;
    const sf = ts.createSourceFile(file, f.text(), ts.ScriptTarget.Latest, true, scope.tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const markers = markerLines(sf);
    for (const rule of rules) {
      for (const node of rule.find(sf)) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
        if (markers.has(line) || markers.has(line - 1)) continue;
        problems.push(
          `${file}:${line + 1} tests must not assert on internals (${rule.name}): ${rule.instead}. ` +
            `If the internal read is the point (for example a migration test), add \`// internals-ok: <reason>\` on the line above (CODING_STANDARDS.md, Tests).`,
        );
      }
    }
  }
  return [...new Set(problems)];
};
