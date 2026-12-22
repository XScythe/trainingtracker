// test-inputs: tests/fixtures
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LYFTA_COLUMNS, lyftaDuration, lyftaSession, lyftaTime, lyftaWorkbook, serialIn2024 } from "./fixtures/synthetic-lyfta";
import { parseLyftaExport } from "./lyfta";

const fixture = new Uint8Array(readFileSync(path.join(__dirname, "..", "..", "tests", "fixtures", "synthetic-lyfta-export.xlsx")));
const parsed = parseLyftaExport(fixture);
const sessionNamed = (title: string) => parsed.sessions.find((s) => s.title === title)!;
const rowsOf = (title: string, exerciseName: string) => sessionNamed(title).rows.filter((r) => r.exerciseName === exerciseName);

/** A wall-clock time on this device, as epoch milliseconds. */
const localTime = (month: number, day: number, hour: number, minute: number) => new Date(2024, month - 1, day, hour, minute).getTime();

/** The one row of a workbook holding `cells`, parsed. */
const parseRow = (cells: Record<string, string | number>) =>
  parseLyftaExport(lyftaWorkbook(lyftaSession("Push", serialIn2024(5, 2, 9), lyftaDuration(0, 30, 0), [{ Exercise: "Dips", ...cells }])))
    .sessions[0].rows[0];

describe("parseLyftaExport", () => {
  it("turns the sheet's rows into Sessions, oldest first, though the export lists the newest first", () => {
    expect(parsed.sessions.map((s) => s.title)).toEqual(["Odd Machines", "Legs and Cardio", "Upper Day"]);
    expect(parsed.skippedRows).toBe(0);
  });

  it("reads the Excel serial date as a wall-clock time and the Duration as a fraction of a day", () => {
    const upper = sessionNamed("Upper Day");
    expect(upper.startedAt).toBe(localTime(3, 8, 7, 15));
    expect(upper.endedAt - upper.startedAt).toBe((52 * 60 + 30) * 1000);
    const odd = sessionNamed("Odd Machines");
    expect(odd.startedAt).toBe(localTime(3, 4, 12, 30));
    expect(odd.endedAt - odd.startedAt).toBe(65 * 60 * 1000);
  });

  it("reads the Time column as minutes:seconds, though it is stored as hours:minutes", () => {
    // Stored as 5:00 h:mm, a 5-minute walk.
    expect(rowsOf("Legs and Cardio", "Walking, Treadmill")).toMatchObject([{ seconds: 300, distanceKm: 0.4 }]);
    expect(rowsOf("Legs and Cardio", "Plank")).toMatchObject([{ seconds: 45 }]);
    expect(parseRow({ Time: lyftaTime(12, 34) }).seconds).toBe(754);
  });

  it('reads an empty weight and the text "null" as no weight', () => {
    expect(rowsOf("Upper Day", "Pullups").map((r) => [r.weightKg, r.reps])).toEqual([
      [null, 8],
      [null, 6],
    ]);
    expect(rowsOf("Legs and Cardio", "Barbell Squat").map((r) => r.weightKg)).toEqual([82.5, 82.5, null]);
  });

  it("keeps each Session's sets in row order, with their Superset id", () => {
    expect(sessionNamed("Upper Day").rows.map((r) => [r.exerciseName, r.supersetId, r.reps])).toEqual([
      ["Pullups", null, 8],
      ["Pullups", null, 6],
      ["Hammer Curls", "1", 10],
      ["Side Lateral Raise", "1", 15],
      ["Hammer Curls", "1", 9],
      ["Side Lateral Raise", "1", 14],
      ["Barbell Bench Press - Medium Grip", null, 8],
      ["Barbell Bench Press - Medium Grip", null, 11],
    ]);
  });

  it("maps NORMAL_SET to working, and any other Set Type to working while saying which it was", () => {
    expect(rowsOf("Upper Day", "Barbell Bench Press - Medium Grip").map((r) => [r.setType, r.unknownSetType])).toEqual([
      ["working", null],
      ["working", "DROP_SET"],
    ]);
  });

  it("counts only whole reps and positive distances and times", () => {
    expect(parseRow({ Reps: 0, Distance: 0, Time: 0 })).toMatchObject({ reps: null, distanceKm: null, seconds: null });
    expect(parseRow({ Reps: 2.5, Weight: -5 })).toMatchObject({ reps: null, weightKg: null });
    expect(parseRow({ Reps: "12", Weight: "22.5" })).toMatchObject({ reps: 12, weightKg: 22.5 });
  });

  it("finds columns by their header, in any order", () => {
    const rows = lyftaSession("Push", serialIn2024(5, 2, 9), lyftaDuration(0, 30, 0), [{ Exercise: "Dips", Reps: 9, Weight: 5 }]);
    const reversed = lyftaWorkbook(rows, LYFTA_COLUMNS.toReversed());
    expect(parseLyftaExport(reversed).sessions[0].rows).toMatchObject([{ exerciseName: "Dips", reps: 9, weightKg: 5 }]);
  });

  it("tells Sessions apart by start time and title", () => {
    const at = serialIn2024(5, 2, 9);
    const set = [{ Exercise: "Dips", Reps: 9 }];
    const workbook = lyftaWorkbook([
      ...lyftaSession("Pull", at, 0, set),
      ...lyftaSession("Push", at, 0, set),
      ...lyftaSession("Push", serialIn2024(5, 1, 9), 0, set),
    ]);
    expect(parseLyftaExport(workbook).sessions.map((s) => [s.title, s.rows.length])).toEqual([
      ["Push", 1],
      ["Pull", 1],
      ["Push", 1],
    ]);
  });

  it("skips and counts a row with no date or no Exercise name", () => {
    const rows = lyftaSession("Push", serialIn2024(5, 2, 9), 0, [{ Exercise: "Dips", Reps: 9 }, { Reps: 9 }]);
    const result = parseLyftaExport(lyftaWorkbook([...rows, { Title: "Push", Exercise: "Dips", Reps: 3 }]));
    expect(result.sessions.map((s) => s.rows.length)).toEqual([1]);
    expect(result.skippedRows).toBe(2);
  });

  it("refuses a file that is not an xlsx, or not a Lyfta export", () => {
    expect(() => parseLyftaExport(new TextEncoder().encode("Title,Date\n"))).toThrow("This is not an xlsx file.");
    expect(() => parseLyftaExport(lyftaWorkbook([], ["Title", "Date"]))).toThrow(
      'This is not a Lyfta export: it has no "Duration" column.',
    );
  });
});
