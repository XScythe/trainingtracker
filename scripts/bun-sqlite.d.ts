declare module "bun:sqlite" {
  export class Database {
    constructor(filename: string, options?: { readonly?: boolean });
    exec(sql: string): void;
    query(sql: string): { all(...params: string[]): unknown[]; run(...params: string[]): void };
    close(): void;
  }
}
