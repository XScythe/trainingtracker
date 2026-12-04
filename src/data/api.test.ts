import { describe, expect, it } from "vitest";
import { createAppDataApi } from "./api";
import { migrateToLatest, migrationCount, openTestDatabase } from "./testing";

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
  it("migrates a database populated at the previous schema version", () => {
    // With a single migration the previous version is the latest; the pattern stays the same
    // when a second migration lands: seed at `previous`, migrate, assert data survived.
    const previous = Math.max(migrationCount() - 1, 1);
    const db = openTestDatabase({ version: previous });
    createAppDataApi(db).setWeightUnit("lb");
    migrateToLatest(db);
    expect(createAppDataApi(db).getWeightUnit()).toBe("lb");
  });

  it("applies to an empty database", () => {
    expect(() => openTestDatabase({ version: 0 })).not.toThrow();
  });
});
