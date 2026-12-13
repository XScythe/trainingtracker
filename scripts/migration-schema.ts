import { Database } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";

const BREAKPOINT = "--> statement-breakpoint";

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

const checkConstraints = (sql: string | null): string[] => {
  const found: string[] = [];
  const pattern = /(?:CONSTRAINT\s+("[^"]+"|`[^`]+`|\w+)\s+)?CHECK\s*\(/gi;
  for (let m = pattern.exec(sql ?? ""); m; m = pattern.exec(sql ?? "")) {
    let depth = 1;
    let i = m.index + m[0].length;
    while (i < (sql ?? "").length && depth > 0) {
      if (sql![i] === "(") depth++;
      if (sql![i] === ")") depth--;
      i++;
    }
    found.push(normalize(sql!.slice(m.index, i)));
  }
  return found.sort();
};

const splitDefinitions = (sql: string | null): string[] => {
  const text = sql ?? "";
  const start = text.indexOf("(");
  if (start < 0) return [];
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let current = "";
  for (let i = start + 1; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
    } else if (ch === "(") {
      depth++;
    } else if (ch === ")") {
      if (depth === 0) break;
      depth--;
    } else if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts.map(normalize).filter(Boolean);
};

const unquote = (name: string) => name.replace(/^["`[]|["`\]]$/g, "").toLowerCase();

const columnSemantics = (sql: string | null): string[] => {
  const lines: string[] = [];
  for (const definition of splitDefinitions(sql)) {
    const match = /^("[^"]+"|`[^`]+`|\[[^\]]+\]|\w+)\s*(.*)$/s.exec(definition);
    if (!match || /^(constraint|primary|unique|check|foreign)\b/i.test(definition)) continue;
    const rest = (match[2] ?? "").replace(/\([^)]*\)/g, "()").replace(/'[^']*'/g, "''");
    const flags = [
      ...[...rest.matchAll(/\bcollate\s+("[^"]+"|`[^`]+`|\w+)/gi)].map((m) => `collate=${unquote(m[1] ?? "")}`),
      ...(/\bunique\b/i.test(rest) ? ["unique"] : []),
      ...(/\bautoincrement\b/i.test(rest) ? ["autoincrement"] : []),
    ];
    lines.push(`${unquote(match[1] ?? "")}: ${flags.sort().join(" ")}`);
  }
  return lines;
};

const describeSchema = (db: Database): string[] => {
  const lines: string[] = [];
  const objects = db
    .query(
      "select type, name, tbl_name, sql from sqlite_master where name not like 'sqlite_%' and name not like '\\_\\_drizzle%' escape '\\' order by type, name",
    )
    .all() as {
    type: string;
    name: string;
    tbl_name: string;
    sql: string | null;
  }[];
  for (const o of objects) {
    if (o.type === "table") {
      lines.push(`table ${o.name}`);
      for (const c of db.query(`pragma table_xinfo("${o.name}")`).all() as Record<string, unknown>[]) {
        lines.push(
          `  column ${o.name}.${c.name} ${String(c.type).toLowerCase()} notnull=${c.notnull} default=${c.dflt_value} pk=${c.pk} hidden=${c.hidden}`,
        );
      }
      for (const f of db.query(`pragma foreign_key_list("${o.name}")`).all() as Record<string, unknown>[]) {
        lines.push(`  fk ${o.name}.${f.from} -> ${f.table}.${f.to} update=${f.on_update} delete=${f.on_delete}`);
      }
      for (const c of checkConstraints(o.sql)) lines.push(`  ${o.name} ${c}`);
      for (const c of columnSemantics(o.sql)) lines.push(`  semantics ${o.name}.${c}`);
      const indexes = db.query(`pragma index_list("${o.name}")`).all() as Record<string, unknown>[];
      for (const ix of indexes) {
        const columns = (db.query(`pragma index_xinfo("${String(ix.name)}")`).all() as Record<string, unknown>[])
          .filter((c) => c.key === 1)
          .map((c) => `${typeof c.name === "string" ? c.name : "<expr>"} coll=${String(c.coll).toLowerCase()} desc=${c.desc}`);
        const label = String(ix.origin) === "c" ? `index ${ix.name}` : `implicit(${ix.origin}) index`;
        lines.push(`  ${o.name} ${label} unique=${ix.unique} partial=${ix.partial} (${columns.join(", ")})`);
      }
      const sequence = o.name !== "sqlite_sequence" && /\bautoincrement\b/i.test(o.sql ?? "");
      lines.push(`  ${o.name} autoincrement=${sequence}`);
    } else if (o.type === "index") {
      lines.push(`index ${o.name} on ${o.tbl_name}: ${normalize(o.sql ?? "")}`);
    } else {
      lines.push(`${o.type} ${o.name}: ${normalize(o.sql ?? "")}`);
    }
  }
  return lines;
};

const applySql = (db: Database, sql: string) => {
  for (const statement of sql.split(BREAKPOINT)) {
    if (statement.replace(/^\s*--.*$/gm, "").trim()) db.exec(statement);
  }
};

const runtimeMappingProblems = (drizzleDir: string, entries: { idx: number; tag: string }[]): string[] => {
  const file = path.join(drizzleDir, "migrations.js");
  if (!fs.existsSync(file)) return ["migrations.js is missing"];
  const source = fs.readFileSync(file, "utf8");
  const imports = new Map<string, string>();
  for (const m of source.matchAll(/import\s+(\w+)\s+from\s+['"]([^'"]+)['"]/g)) imports.set(m[1] ?? "", m[2] ?? "");
  const body = /migrations:\s*\{([^}]*)\}/.exec(source)?.[1] ?? "";
  const mapped = new Map<string, string>();
  for (const part of body.split(",")) {
    const [key, value] = part.split(":").map((x) => x.trim());
    if (key) mapped.set(key, value ?? key);
  }
  const problems: string[] = [];
  const keys = new Set<string>();
  for (const entry of entries) {
    const key = `m${String(entry.idx).padStart(4, "0")}`;
    keys.add(key);
    const identifier = mapped.get(key);
    if (identifier === undefined) {
      problems.push(`migrations.js has no ${key} for journal entry ${entry.tag}`);
      continue;
    }
    const target = imports.get(identifier);
    if (path.posix.normalize(target ?? "") !== `${entry.tag}.sql`) {
      problems.push(`migrations.js maps ${key} to ${target ?? "nothing"}, expected ./${entry.tag}.sql`);
    }
  }
  for (const key of mapped.keys()) {
    if (!keys.has(key)) problems.push(`migrations.js maps ${key}, which has no journal entry`);
  }
  return problems;
};

export const schemaFromJournal = (drizzleDir: string): string[] => {
  const journal = JSON.parse(fs.readFileSync(path.join(drizzleDir, "meta/_journal.json"), "utf8")) as {
    entries: { idx: number; tag: string }[];
  };
  const problems = runtimeMappingProblems(drizzleDir, journal.entries);
  if (problems.length > 0) throw new Error(problems.join("; "));
  const db = new Database(":memory:");
  try {
    for (const entry of journal.entries) {
      const file = path.join(drizzleDir, `${entry.tag}.sql`);
      if (!fs.existsSync(file)) throw new Error(`journal entry ${entry.tag} has no ${entry.tag}.sql`);
      applySql(db, fs.readFileSync(file, "utf8"));
    }
    return describeSchema(db);
  } finally {
    db.close();
  }
};

export const schemaDifferences = (declared: string[], applied: string[]): string[] => [
  ...declared.filter((l) => !applied.includes(l)).map((l) => `missing from migrations: ${l.trim()}`),
  ...applied.filter((l) => !declared.includes(l)).map((l) => `unexpected in migrations: ${l.trim()}`),
];
