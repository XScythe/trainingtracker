/**
 * `CODING_STANDARDS.md` says tests go through a module's public interface and never assert on internals. Six PRs in a row
 * (#83, #84, #86, #89, #90, #91) reached review with the same blocking finding, so the shapes it keeps taking are checked here,
 * by `repo-guards.ts` as part of `bun run check`.
 *
 * The check reads each test file with the TypeScript parser, so it decides from the program's own syntax tree and not from text:
 * a comment, a test title or a fixture string that merely contains a pattern is never flagged, and a rule fires only on the code
 * shape it names. Three rules, each a shape in the tree:
 *
 * - raw table or schema read: a call `<x>.select(…)` / `.selectDistinct(…)` that is followed by `.from(…)` (a Drizzle query); the
 *   identifier `sqlite_master` or `sqlite_schema`; and a row-returning call whose argument is SQL, unless that SQL starts with a
 *   write keyword: `all`, `get`, `values` or `execute` with a `sql` tagged template or `sql.raw(…)`, and the SQLite driver's
 *   `getAllSync`, `getFirstSync`, `getAllAsync` or `getFirstAsync` with a string or template literal (`cache.get("SELECT …")` on a
 *   `Map` is not SQL). The write keywords are `INSERT`, `UPDATE`, `DELETE`, `REPLACE`, `CREATE`, `DROP`, `ALTER`,
 *   `BEGIN`, `COMMIT` and `ROLLBACK`; `INSERT … SELECT … FROM`, `INSERT … RETURNING` and `db.run(…)` are seeding, so they pass. A read through `db.get("SELECT …")` with a plain string is outside the rule.
 * - host-node `.props.children`: `x.props.children`, `x.props?.children`, `x.props["children"]` and `const { children } = x.props`.
 * - workflow step trail: `expect(<expression>)` where the expression reads a name `steps` (`steps`, `run.steps`, `steps.length`, …).
 *
 * Seeding is not asserting; what is flagged is *reading* the database or a host node back. A site that really must (a migration
 * test reading a table the data API never exposes) says why on the line above or the same line: `// internals-ok: <reason>` (a real
 * `//` comment; the same text in a string does nothing). A whole legacy file goes in `testInternalsAllowlist` in
 * `factory/repo-guards.json`, with a reason.
 *
 * Outside the rules, on purpose: a Drizzle `.select()` whose `.from(…)` is called on another statement, relational `db.query…`
 * reads, SQL built by a helper before it reaches the call, `.props.children` reached through a renamed variable, and every other
 * kind of internal assertion (private functions, mock call order, hidden state), which review still judges.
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
const DRIVER_READERS = new Set(["getAllSync", "getFirstSync", "getAllAsync", "getFirstAsync"]);
const WRITES = new Set(["INSERT", "UPDATE", "DELETE", "REPLACE", "CREATE", "DROP", "ALTER", "BEGIN", "COMMIT", "ROLLBACK"]);
const SCHEMA_TABLES = new Set(["sqlite_master", "sqlite_schema"]);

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

const leadingKeyword = (sql: string): string => /^(?:\s|--[^\n]*\n?|\/\*[\s\S]*?\*\/)*([A-Za-z_]*)/.exec(sql)?.[1]?.toUpperCase() ?? "";

const rawTableRead = (sf: ts.SourceFile): ts.Node[] => {
  const hits: ts.Node[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isIdentifier(n) && SCHEMA_TABLES.has(n.text)) hits.push(n);
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const { name } = n.expression;
      const parent = n.parent;
      if (SELECTS.has(name.text) && ts.isPropertyAccessExpression(parent) && parent.expression === n && parent.name.text === "from") {
        hits.push(name);
      } else if (DRIZZLE_READERS.has(name.text) || DRIVER_READERS.has(name.text)) {
        const sql = sqlText(n.arguments[0], DRIVER_READERS.has(name.text));
        if (sql !== undefined && !WRITES.has(leadingKeyword(sql))) hits.push(name);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
};

const hostChildren = (sf: ts.SourceFile): ts.Node[] => {
  const isProps = (e: ts.Expression) =>
    (ts.isPropertyAccessExpression(e) && e.name.text === "props") ||
    (ts.isElementAccessExpression(e) && ts.isStringLiteralLike(e.argumentExpression) && e.argumentExpression.text === "props");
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

const stepTrail = (sf: ts.SourceFile): ts.Node[] => {
  const hits: ts.Node[] = [];
  const visit = (n: ts.Node) => {
    if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === "expect" &&
      n.arguments[0] &&
      readsSteps(n.arguments[0])
    ) {
      hits.push(n.expression);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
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
    name: "workflow step trail",
    appliesTo: (s) => s.area === "factory/scripts",
    find: stepTrail,
    instead:
      "assert what the workflow produced (the rendered brief, the comment or PR it wrote, the collaborator it called), not the order of its step names",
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
