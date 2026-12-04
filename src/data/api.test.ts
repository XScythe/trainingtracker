import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createAppDataApi } from "./api";
import { migrateToLatest, openTestDatabase } from "./testing";

describe("app data API settings", () => {
  it("has no weight unit before one is chosen", () => {
    expect(createAppDataApi(openTestDatabase()).getWeightUnit()).toBeNull();
  });

  it("stores and replaces the weight unit", () => {
    const api = createAppDataApi(openTestDatabase());
    api.setWeightUnit("lb");
    expect(api.getWeightUnit()).toBe("lb");
    api.setWeightUnit("kg");
    expect(api.getWeightUnit()).toBe("kg");
  });

  it("keeps the unit when reopened on the same database", () => {
    const db = openTestDatabase();
    createAppDataApi(db).setWeightUnit("lb");
    expect(createAppDataApi(db).getWeightUnit()).toBe("lb");
  });
});

describe("migrations", () => {
  it("upgrades a populated version-0 database to the latest schema", () => {
    const db = openTestDatabase({ version: 0 });
    db.run(sql`CREATE TABLE seed (id integer PRIMARY KEY, name text)`);
    db.run(sql`INSERT INTO seed (id, name) VALUES (1, 'bench press')`);

    migrateToLatest(db);

    expect(db.all(sql`SELECT id, name FROM seed`)).toEqual([{ id: 1, name: "bench press" }]);
    const api = createAppDataApi(db);
    expect(api.getWeightUnit()).toBeNull();
    api.setWeightUnit("lb");
    expect(api.getWeightUnit()).toBe("lb");
  });
});
