/** Reads the cells of an xlsx workbook's first sheet: a zip of XML parts. Values only, no styles or formulas. */
import { strFromU8, unzipSync } from "fflate";
import { SaxesParser } from "saxes";

/** A number as stored (a date or duration is its Excel serial), a text, or null for an empty cell. */
export type Cell = string | number | null;

const SHARED_STRINGS = "xl/sharedStrings.xml";
const SHEET = /^xl\/worksheets\/sheet(\d+)\.xml$/;

interface XmlHandlers {
  open: (name: string, attributes: Record<string, string>) => void;
  close: (name: string) => void;
  text: (text: string) => void;
}

/** Walks one XML part, naming elements without their namespace prefix. */
function walk(xml: Uint8Array, { open, close, text }: XmlHandlers) {
  const parser = new SaxesParser();
  const local = (name: string) => name.slice(name.indexOf(":") + 1);
  parser.on("opentag", (tag) => open(local(tag.name), tag.attributes));
  parser.on("closetag", (tag) => close(local(tag.name)));
  parser.on("text", text);
  parser.write(strFromU8(xml)).close();
}

/** The shared strings table; a rich text entry's runs join into one string. */
function sharedStrings(xml: Uint8Array): string[] {
  const strings: string[] = [];
  let current = "";
  let inText = false;
  walk(xml, {
    open(name) {
      if (name === "si") current = "";
      if (name === "t") inText = true;
    },
    close(name) {
      if (name === "si") strings.push(current);
      if (name === "t") inText = false;
    },
    text(text) {
      if (inText) current += text;
    },
  });
  return strings;
}

/** "A" is column 0, "Z" 25, "AA" 26. */
const columnOf = (reference: string) =>
  Array.from(reference.replace(/\d+$/, ""), (letter) => letter.charCodeAt(0) - 64).reduce((column, digit) => column * 26 + digit, 0) - 1;

function sheetRows(xml: Uint8Array, strings: readonly string[]): Cell[][] {
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let column = 0;
  let type: string | undefined;
  let value = "";
  let inValue = false;
  const cellValue = (): Cell => {
    if (value === "" || type === "e") return null;
    if (type === "s") return strings[Number(value)] ?? null;
    if (type === "str" || type === "inlineStr") return value;
    return Number(value);
  };
  walk(xml, {
    open(name, attributes) {
      if (name === "row") row = [];
      if (name === "c") {
        column = attributes.r ? columnOf(attributes.r) : row.length;
        type = attributes.t;
        value = "";
      }
      // A cell's value is in <v>, or in <t> for a text written inline.
      if (name === "v" || name === "t") inValue = true;
    },
    close(name) {
      if (name === "v" || name === "t") inValue = false;
      if (name === "c") row[column] = cellValue();
      if (name === "row") rows.push(Array.from(row, (cell) => cell ?? null));
    },
    text(text) {
      if (inValue) value += text;
    },
  });
  return rows;
}

/** The first sheet's rows, each as its cells by column. Throws a RangeError for a file that is not an xlsx workbook. */
export function readFirstSheet(bytes: Uint8Array): Cell[][] {
  const notXlsx = () => new RangeError("This is not an xlsx file.");
  let parts: Record<string, Uint8Array>;
  try {
    parts = unzipSync(bytes, { filter: (file) => file.name === SHARED_STRINGS || SHEET.test(file.name) });
  } catch {
    throw notXlsx();
  }
  const [first] = Object.keys(parts)
    .filter((name) => SHEET.test(name))
    .sort((a, b) => Number(SHEET.exec(a)![1]) - Number(SHEET.exec(b)![1]));
  const sheet = first === undefined ? undefined : parts[first];
  if (sheet === undefined) throw notXlsx();
  try {
    return sheetRows(sheet, parts[SHARED_STRINGS] ? sharedStrings(parts[SHARED_STRINGS]) : []);
  } catch {
    throw notXlsx();
  }
}
