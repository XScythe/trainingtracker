/**
 * A synthetic Lyfta export: the columns, cell formats and quirks of the real one, with invented data. Tests build
 * workbooks from it, and `scripts/generate-lyfta-fixture.ts` writes `tests/fixtures/synthetic-lyfta-export.xlsx`.
 */
import { strToU8, zipSync } from "fflate";

export const LYFTA_COLUMNS = [
  "Title",
  "Date",
  "Duration",
  "Exercise",
  "Superset id",
  "Weight",
  "Reps",
  "Distance",
  "Time",
  "Set Type",
] as const;

type Column = (typeof LYFTA_COLUMNS)[number];

/** One set as the export holds it; a column left out is an empty cell. Dates and durations are Excel serials. */
export type LyftaFixtureRow = Partial<Record<Column, string | number>>;

/** The cell styles of the export: date-time, h:mm:ss for "Duration" and h:mm for "Time". */
const STYLE_OF: Partial<Record<Column, number>> = { Date: 2, Duration: 3, Time: 4 };

/** "Time" as the export stores it: minutes:seconds typed into an hours:minutes cell, a fraction of a day. */
export const lyftaTime = (minutes: number, seconds: number) => (minutes * 60 + seconds) / (24 * 60);

/** "Duration": a real length of time, as a fraction of a day. */
export const lyftaDuration = (hours: number, minutes: number, seconds: number) => (hours * 3600 + minutes * 60 + seconds) / 86400;

/** The Excel serial (1900 date system) of a wall-clock time in 2024; 45292 is 1 January 2024. */
export function serialIn2024(month: number, day: number, hour = 0, minute = 0, second = 0): number {
  const monthStarts = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];
  const monthStart = monthStarts[month - 1];
  if (monthStart === undefined) throw new RangeError(`No month ${month}.`);
  return 45292 + monthStart + (day - 1) + (hour * 3600 + minute * 60 + second) / 86400;
}

/** The rows of one Session: its title, date and duration repeated on each set, as the export does. */
export function lyftaSession(title: string, date: number, duration: number, sets: LyftaFixtureRow[]): LyftaFixtureRow[] {
  return sets.map((set) => ({ Title: title, Date: date, Duration: duration, "Set Type": "NORMAL_SET", ...set }));
}

const upperDay = lyftaSession("Upper Day", serialIn2024(3, 8, 7, 15, 0), lyftaDuration(0, 52, 30), [
  { Exercise: "Pullups", Weight: "null", Reps: 8 },
  { Exercise: "Pullups", Reps: 6 },
  { Exercise: "Hammer Curls", "Superset id": 1, Weight: 12, Reps: 10 },
  { Exercise: "Side Lateral Raise", "Superset id": 1, Weight: 7, Reps: 15 },
  { Exercise: "Hammer Curls", "Superset id": 1, Weight: 12, Reps: 9 },
  { Exercise: "Side Lateral Raise", "Superset id": 1, Weight: 7, Reps: 14 },
  { Exercise: "Barbell Bench Press - Medium Grip", Weight: 47.5, Reps: 8 },
  { Exercise: "Barbell Bench Press - Medium Grip", Weight: 35, Reps: 11, "Set Type": "DROP_SET" },
]);

const legsAndCardio = lyftaSession("Legs and Cardio", serialIn2024(3, 6, 18, 0, 0), lyftaDuration(0, 41, 0), [
  { Exercise: "Barbell Squat", Weight: 82.5, Reps: 5 },
  { Exercise: "Barbell Squat", Weight: 82.5, Reps: 4 },
  { Exercise: "Barbell Squat", Reps: 7 },
  { Exercise: "Plank", Weight: "null", Time: lyftaTime(0, 45) },
  { Exercise: "Walking, Treadmill", Weight: "null", Distance: 0.4, Time: lyftaTime(5, 0) },
]);

/** Has a name no Exercise carries, so it waits for review. */
const oddMachines = lyftaSession("Odd Machines", serialIn2024(3, 4, 12, 30, 0), lyftaDuration(1, 5, 0), [
  { Exercise: "Barbell Squat", Weight: 60, Reps: 10 },
  { Exercise: "Imaginary Sled Contraption", Weight: 25, Reps: 12 },
]);

/** The export's rows: Sessions newest first, each Session's sets in the order they were performed. */
export const SYNTHETIC_LYFTA_ROWS: LyftaFixtureRow[] = [...upperDay, ...legsAndCardio, ...oddMachines];

const escapeXml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const columnLetter = (index: number) => String.fromCharCode(65 + index);

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const SPREADSHEET = "application/vnd.openxmlformats-officedocument.spreadsheetml";

const STYLES = `${XML}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd h:mm:ss"/></numFmts><fonts count="1"><font/></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="21" applyNumberFormat="1"/><xf numFmtId="20" applyNumberFormat="1"/></cellXfs></styleSheet>`;

/**
 * A one-sheet xlsx workbook laid out as the export is: a header row, text in the shared strings table, numbers inline
 * and empty cells left out. The same input always gives the same bytes.
 */
export function lyftaWorkbook(rows: readonly LyftaFixtureRow[], columns: readonly string[] = LYFTA_COLUMNS): Uint8Array {
  const strings: string[] = [];
  const shared = (text: string) => {
    const at = strings.indexOf(text);
    return at >= 0 ? at : strings.push(text) - 1;
  };
  const cell = (ref: string, value: string | number, style: number) =>
    typeof value === "number" ? `<c r="${ref}" s="${style}"><v>${value}</v></c>` : `<c r="${ref}" s="1" t="s"><v>${shared(value)}</v></c>`;
  const header = columns.map((name, i) => cell(`${columnLetter(i)}1`, name, 1)).join("");
  const body = rows
    .map((row, r) => {
      const cells = columns
        .map((name, i) => {
          const value = row[name as Column];
          return value === undefined ? "" : cell(`${columnLetter(i)}${r + 2}`, value, STYLE_OF[name as Column] ?? 1);
        })
        .join("");
      return `<row r="${r + 2}">${cells}</row>`;
    })
    .join("");
  const files = {
    "[Content_Types].xml": `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${SPREADSHEET}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${SPREADSHEET}.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${SPREADSHEET}.sharedStrings+xml"/><Override PartName="/xl/styles.xml" ContentType="${SPREADSHEET}.styles+xml"/></Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="${PACKAGE_RELS}"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML}<Relationships xmlns="${PACKAGE_RELS}"><Relationship Id="rId1" Type="${RELS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RELS}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": STYLES,
    "xl/worksheets/sheet1.xml": `${XML}<worksheet xmlns="${MAIN}"><sheetData><row r="1">${header}</row>${body}</sheetData></worksheet>`,
    "xl/sharedStrings.xml": `${XML}<sst xmlns="${MAIN}" uniqueCount="${strings.length}">${strings.map((s) => `<si><t>${escapeXml(s)}</t></si>`).join("")}</sst>`,
  };
  const entries = Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)]));
  // A fixed timestamp (zip dates start in 1980), so regenerating the fixture changes nothing.
  return zipSync(entries, { mtime: new Date(2000, 0, 1) });
}
