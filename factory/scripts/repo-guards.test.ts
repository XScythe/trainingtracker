import { describe, expect, test } from "bun:test";
import { checkPersonalData, checkSizes } from "./repo-guards";

const none = { sizeAllowlist: [] };
const limits = { maxFileBytes: 100, maxAssetsBytes: 150 };

describe("size guard", () => {
  test("fails on a file over the limit", () => {
    expect(checkSizes([{ path: "big.bin", bytes: 101 }], none, limits)).toHaveLength(1);
  });
  test("passes an allowlisted file with a reason, fails without one", () => {
    const f = [{ path: "big.bin", bytes: 101 }];
    expect(checkSizes(f, { sizeAllowlist: [{ path: "big.bin", reason: "dataset" }] }, limits)).toEqual([]);
    expect(checkSizes(f, { sizeAllowlist: [{ path: "big.bin", reason: " " }] }, limits).length).toBeGreaterThan(0);
  });
  test("fails when assets/ exceeds its budget", () => {
    const f = [{ path: "assets/a.png", bytes: 80 }, { path: "assets/b.png", bytes: 80 }];
    expect(checkSizes(f, none, limits)).toHaveLength(1);
  });
});

describe("personal data guard", () => {
  test("fails on spreadsheets and csv outside fixtures", () => {
    for (const p of ["lyfta.xlsx", "a/old.xls", "data/sets.csv"]) expect(checkPersonalData([{ path: p, bytes: 1 }])).toHaveLength(1);
  });
  test("fails on Backup-shaped JSON outside fixtures", () => {
    const f = { path: "my.json", bytes: 1, text: () => '{"backupVersion":1,"setLogs":[]}' };
    expect(checkPersonalData([f])).toHaveLength(1);
  });
  test("requires fixtures to be marked synthetic", () => {
    expect(checkPersonalData([{ path: "tests/fixtures/lyfta.csv", bytes: 1 }])).toHaveLength(1);
    expect(checkPersonalData([{ path: "tests/fixtures/synthetic-lyfta.csv", bytes: 1 }])).toEqual([]);
  });
  test("ignores ordinary json", () => {
    expect(checkPersonalData([{ path: "a.json", bytes: 1, text: () => '{"name":"x"}' }])).toEqual([]);
  });
});
