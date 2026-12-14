import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDataApi } from "./api";
import { createTestAppDataApi, migrateToLatest, openTestDatabase, setWeightUnitAtOldVersion } from "./testing";
import { displayToKg, formatWeight, kg } from "../domain/units";

/** Local time on a day of March 2026. */
const at = (day: number, hour = 8) => new Date(2026, 2, day, hour).getTime();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at(20, 18));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("Weigh-ins", () => {
  it("are none at first", () => {
    const api = createTestAppDataApi();
    expect(api.listWeighIns()).toEqual([]);
    expect(api.getBodyWeightKg(at(20))).toBeNull();
  });

  it("are added and listed oldest first, kept across a restart", () => {
    const db = openTestDatabase();
    const api = createAppDataApi(db, []);
    const later = api.addWeighIn({ weightKg: kg(81), recordedAt: at(3) });
    const earlier = api.addWeighIn({ weightKg: kg(80), recordedAt: at(1) });
    expect(createAppDataApi(db, []).listWeighIns()).toEqual([earlier, later]);
    expect(api.getWeighIn(later.id)).toEqual({ id: later.id, weightKg: 81, recordedAt: at(3) });
  });

  it("are stored in kg, whatever unit the user reads them in", () => {
    const api = createTestAppDataApi();
    api.setWeightUnit("lb");
    const added = api.addWeighIn({ weightKg: displayToKg(180, "lb"), recordedAt: at(1) });
    expect(api.getWeighIn(added.id)!.weightKg).toBeCloseTo(81.65, 2);
    api.setWeightUnit("kg");
    expect(formatWeight(api.listWeighIns()[0].weightKg, "kg")).toBe("81.6");
    expect(formatWeight(api.listWeighIns()[0].weightKg, "lb")).toBe("180");
  });

  it("of one day and time stay in the order they were added", () => {
    const api = createTestAppDataApi();
    api.addWeighIn({ weightKg: kg(80), recordedAt: at(1, 12) });
    api.addWeighIn({ weightKg: kg(79), recordedAt: at(1, 12) });
    expect(api.listWeighIns().map((w) => w.weightKg)).toEqual([80, 79]);
    expect(api.getBodyWeightKg(at(1))).toBe(79);
  });

  it("are edited in weight and date", () => {
    const api = createTestAppDataApi();
    const first = api.addWeighIn({ weightKg: kg(80), recordedAt: at(1) });
    const second = api.addWeighIn({ weightKg: kg(81), recordedAt: at(2) });
    api.updateWeighIn(first.id, { weightKg: kg(82.5), recordedAt: at(3) });
    expect(api.listWeighIns()).toEqual([second, { id: first.id, weightKg: 82.5, recordedAt: at(3) }]);
  });

  it("are deleted one at a time", () => {
    const api = createTestAppDataApi();
    const first = api.addWeighIn({ weightKg: kg(80), recordedAt: at(1) });
    const second = api.addWeighIn({ weightKg: kg(81), recordedAt: at(2) });
    api.deleteWeighIn(first.id);
    expect(api.listWeighIns()).toEqual([second]);
    expect(api.getWeighIn(first.id)).toBeNull();
  });

  it("refuse a weight of nothing and a date after today, saving nothing", () => {
    const api = createTestAppDataApi();
    const kept = api.addWeighIn({ weightKg: kg(80), recordedAt: at(1) });
    expect(() => api.addWeighIn({ weightKg: kg(0), recordedAt: at(1) })).toThrow("weight must be above 0 kg");
    expect(() => api.addWeighIn({ weightKg: kg(80), recordedAt: at(21) })).toThrow("date must not be after today");
    expect(() => api.updateWeighIn(kept.id, { weightKg: kg(-1), recordedAt: at(1) })).toThrow("weight must be above 0 kg");
    expect(api.listWeighIns()).toEqual([kept]);
  });

  it("cannot edit or delete one that does not exist", () => {
    const api = createTestAppDataApi();
    expect(() => api.updateWeighIn("nope", { weightKg: kg(80), recordedAt: at(1) })).toThrow("no Weigh-in nope");
    expect(() => api.deleteWeighIn("nope")).toThrow("no Weigh-in nope");
  });

  it("give the body weight on a day from the latest Weigh-in on or before it", () => {
    const api = createTestAppDataApi();
    api.addWeighIn({ weightKg: kg(80), recordedAt: at(2) });
    api.addWeighIn({ weightKg: kg(82), recordedAt: at(5, 20) });
    expect(api.getBodyWeightKg(at(1))).toBeNull();
    expect(api.getBodyWeightKg(at(4))).toBe(80);
    expect(api.getBodyWeightKg(at(5, 6))).toBe(82);
  });

  it("arrive in a database that already has data, which is kept", () => {
    const db = openTestDatabase({ version: 10 });
    setWeightUnitAtOldVersion(db, "lb");
    db.run(sql`INSERT INTO sessions (id, title, started_at, ended_at) VALUES ('s1', 'Freestyle', ${at(1)}, ${at(1, 9)})`);

    migrateToLatest(db);

    const api = createAppDataApi(db, []);
    expect(api.getWeightUnit()).toBe("lb");
    expect(api.getSession("s1")?.title).toBe("Freestyle");
    expect(api.listWeighIns()).toEqual([]);
    api.addWeighIn({ weightKg: kg(80), recordedAt: at(2) });
    expect(api.getBodyWeightKg(at(2))).toBe(80);
  });
});
