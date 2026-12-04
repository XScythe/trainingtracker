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

export const describeSchema = (db: Database): string[] => {
  const lines: string[] = [];
  const objects = db.query("select type, name, tbl_name, sql from sqlite_master where name not like 'sqlite_%' and name not like '\\_\\_drizzle%' escape '\\' order by type, name").all() as {
    type: string;
    name: string;
    tbl_name: string;
    sql: string | null;
  }[];
  for (const o of objects) {
    if (o.type === "table") {
      lines.push(`table ${o.name}`);
      for (const c of db.query(`pragma table_xinfo("${o.name}")`).all() as Record<string, unknown>[]) {
        lines.push(`  column ${o.name}.${c.name} ${String(c.type).toLowerCase()} notnull=${c.notnull} default=${c.dflt_value} pk=${c.pk} hidden=${c.hidden}`);
      }
      for (const f of db.query(`pragma foreign_key_list("${o.name}")`).all() as Record<string, unknown>[]) {
        lines.push(`  fk ${o.name}.${f.from} -> ${f.table}.${f.to} update=${f.on_update} delete=${f.on_delete}`);
      }
      for (const c of checkConstraints(o.sql)) lines.push(`  ${o.name} ${c}`);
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

export const schemaFromJournal = (drizzleDir: string): string[] => {
  const journal = JSON.parse(fs.readFileSync(path.join(drizzleDir, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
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

export const schemaFromGeneratedDir = (dir: string): string[] => schemaFromJournal(dir);

export const schemaDifferences = (declared: string[], applied: string[]): string[] => [
  ...declared.filter((l) => !applied.includes(l)).map((l) => `missing from migrations: ${l.trim()}`),
  ...applied.filter((l) => !declared.includes(l)).map((l) => `unexpected in migrations: ${l.trim()}`),
];
