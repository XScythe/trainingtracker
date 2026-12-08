// The two states of a PR that tests use to decide whether a risk rating may be kept. Synthetic files only.
import type { PrStates, Tree } from "./pr-repo";

const lines = (...all: string[]) => all.map((line) => `${line}\n`).join("");
const file = (content: Tree[string]): Tree => ({ "src/a.ts": content });
/** A head that changed while main stood still: what a rework does. */
const reworked = (base: Tree, rated: Tree, now: Tree): PrStates => ({ base, rated, now });

const PLAIN = file(lines("const a = 1;", 'export const label = "Start";'));
const labelled = (label: string) => file(lines("const a = 1;", `export const label = "${label}";`));
const block = (value: string) => ["job: {", "  name: x,", "  on: push,", `  retries: ${value},`, "  shell: sh,", "  os: linux,", "}"];
const blocks = (first: string, second: string) => file(lines(...block(first), ...block(second), ...block("0")));
// Two identical places, each with the same three lines of context on both sides, which is all a diff shows.
const PADDING = ["{", "  x,", "  y,"];
const CLOSING = ["  z,", "  w,", "}"];
const repeated = (first: string[], second: string[]) =>
  file(lines(...PADDING, ...first, ...CLOSING, ...PADDING, ...second, ...CLOSING, ...PADDING, ...CLOSING));

/** The PR makes different edits now: the rating no longer holds. */
export const CHANGED: [string, PrStates][] = [
  ["spacing inside a TypeScript string", reworked(PLAIN, labelled("StartSession"), labelled("Start Session"))],
  [
    "YAML indentation",
    reworked(
      { "ci.yml": lines("jobs:") },
      { "ci.yml": lines("jobs:", "  a:", "    run: x", "    env: y") },
      { "ci.yml": lines("jobs:", "  a:", "    run: x", "  env: y") },
    ),
  ],
  ["LF becoming CRLF", reworked(PLAIN, { ...PLAIN, "src/b.ts": "a\nb\n" }, { ...PLAIN, "src/b.ts": "a\r\nb\r\n" })],
  ["the final newline removed", reworked(PLAIN, labelled("Go"), file('const a = 1;\nexport const label = "Go";'))],
  ["the final newline added back", reworked(PLAIN, file('const a = 1;\nexport const label = "Go";'), labelled("Go"))],
  ["paths that differ by one space", reworked(PLAIN, { ...PLAIN, "src/a b.ts": "x\n" }, { ...PLAIN, "src/ab.ts": "x\n" })],
  ["the same replacement moved between repeated blocks", reworked(blocks("1", "1"), blocks("2", "1"), blocks("1", "2"))],
  [
    "the same insertion moved between repeated blocks",
    reworked(repeated(["  a,"], ["  a,"]), repeated(["  a,", "  b,"], ["  a,"]), repeated(["  a,"], ["  a,", "  b,"])),
  ],
  [
    "the same deletion moved between repeated blocks",
    reworked(repeated(["  a,", "  b,"], ["  a,", "  b,"]), repeated(["  a,"], ["  a,", "  b,"]), repeated(["  a,", "  b,"], ["  a,"])),
  ],
  ["a tab becoming spaces", reworked({ Makefile: "all:\n" }, { Makefile: "all:\n\tgo\n" }, { Makefile: "all:\n        go\n" })],
  ["a trailing space", reworked(PLAIN, labelled("Go"), file('const a = 1;\nexport const label = "Go"; \n'))],
  ["a blank line", reworked(PLAIN, labelled("Go"), file('const a = 1;\n\nexport const label = "Go";\n'))],
  ["the executable bit", reworked(PLAIN, labelled("Go"), file({ executable: 'const a = 1;\nexport const label = "Go";\n' }))],
  ["spacing in a file Git calls binary", reworked({ "a.bin": "\0\n" }, { "a.bin": "\0\nab\n" }, { "a.bin": "\0\na b\n" })],
  [
    "bytes that are not UTF-8",
    reworked({ "a.txt": "x\n" }, { "a.txt": new Uint8Array([0xe9, 10]) }, { "a.txt": new Uint8Array([0xe8, 10]) }),
  ],
  ["a symlink's target", reworked(PLAIN, { ...PLAIN, link: { link: "a b" } }, { ...PLAIN, link: { link: "ab" } })],
];

// main moves and the head merges it. `ABOVE`, `HERE` and `BELOW` are three neighbouring lines of one file.
const around = (before: string[], here: string[], after: string[]) =>
  file(lines("one", "two", ...before, ...here, ...after, "five", "six"));
const merged = (
  base: [string[], string[], string[]],
  rated: string[],
  main: [string[], string[]],
  now: [string[], string[], string[]] = [main[0], rated, main[1]],
): PrStates => ({
  base: around(...base),
  rated: around(base[0], rated, base[2]),
  baseNow: around(main[0], base[1], main[1]),
  now: around(...now),
});
const ABC: [string[], string[], string[]] = [["above"], ["here"], ["below"]];
const NEIGHBOURS: [string, [string[], string[]]][] = [
  ["replaces the line above", [["ABOVE"], ["below"]]],
  ["replaces the line below", [["above"], ["BELOW"]]],
  ["replaces both neighbours", [["ABOVE"], ["BELOW"]]],
  ["inserts just above", [["above", "new"], ["below"]]],
  ["inserts just below", [["above"], ["new", "below"]]],
  ["deletes the line above", [[], ["below"]]],
  ["deletes the line below", [["above"], []]],
  ["inserts lines two above", [["new", "newer", "newest", "above"], ["below"]]],
];
const EDITS: [string, string[]][] = [
  ["a replaced line", ["HERE"]],
  ["a deleted line", []],
];
const INSERTION: [string[], string[], string[]] = [["above"], [], ["below"]];

/** main moved around an edit the PR still makes in the same place: the rating holds. */
export const KEPT: [string, PrStates][] = [
  ...EDITS.flatMap(([edit, rated]) =>
    NEIGHBOURS.map(([move, main]): [string, PrStates] => [`${edit} when main ${move}`, merged(ABC, rated, main)]),
  ),
  // An insertion has no line of its own: the line on one side of it has to survive main.
  ["an insertion when main replaces the line above", merged(INSERTION, ["added"], [["ABOVE"], ["below"]])],
  ["an insertion when main replaces the line below", merged(INSERTION, ["added"], [["above"], ["BELOW"]])],
  ["an insertion when main deletes the line above", merged(INSERTION, ["added"], [[], ["below"]])],
  [
    "an insertion kept before main's at the same spot",
    merged(INSERTION, ["added"], [["above", "new"], ["below"]], [["above"], ["added"], ["new", "below"]]),
  ],
  ["an insertion kept after main's at the same spot", merged(INSERTION, ["added"], [["above", "new"], ["below"]])],
  [
    "two edits when main deletes the line between them",
    {
      base: file(lines("a", "between", "b", "end")),
      rated: file(lines("A", "between", "B", "end")),
      baseNow: file(lines("a", "b", "end")),
      now: file(lines("A", "B", "end")),
    },
  ],
  [
    "a CRLF file without a final newline",
    {
      base: file("above\r\nhere\r\nbelow"),
      rated: file("above\r\nHERE\r\nbelow"),
      baseNow: file("ABOVE\r\nhere\r\nbelow"),
      now: file("ABOVE\r\nHERE\r\nbelow"),
    },
  ],
  [
    "an edit when main makes the file executable",
    {
      base: file("above\nhere\n"),
      rated: file("above\nHERE\n"),
      baseNow: file({ executable: "above\nhere\n" }),
      now: file({ executable: "above\nHERE\n" }),
    },
  ],
  [
    "a mode change when main edits the file",
    {
      base: file("above\nhere\n"),
      rated: file({ executable: "above\nhere\n" }),
      baseNow: file("ABOVE\nhere\n"),
      now: file({ executable: "ABOVE\nhere\n" }),
    },
  ],
  [
    "an added file under a path with spaces when main edits another file",
    {
      base: file("a\n"),
      rated: { ...file("a\n"), "docs/a  new file.md": "text\n" },
      baseNow: file("b\n"),
      now: { ...file("b\n"), "docs/a  new file.md": "text\n" },
    },
  ],
];

/** main moved, and the head does more, less or something else than before (or Git cannot say it does the same). */
export const MOVED_AND_CHANGED: [string, PrStates][] = [
  ["spacing in the PR's line", merged(ABC, ["HERE"], [["ABOVE"], ["below"]], [["ABOVE"], ["HE RE"], ["below"]])],
  ["main's neighbouring edit dropped", merged(ABC, ["HERE"], [["ABOVE"], ["below"]], [["above"], ["HERE"], ["below"]])],
  ["an edit added by the resolution", merged(ABC, ["HERE"], [["ABOVE"], ["below"]], [["ABOVE"], ["HERE", "more"], ["below"]])],
  ["the PR's edit dropped by the resolution", merged(ABC, ["HERE"], [["ABOVE"], ["below"]], [["ABOVE"], ["here"], ["below"]])],
  [
    "an insertion moved across main's replaced line",
    merged(INSERTION, ["added"], [["ABOVE"], ["below"]], [[], ["added", "ABOVE"], ["below"]]),
  ],
  [
    "an insertion put inside main's new lines",
    merged(INSERTION, ["added"], [["above", "n1", "n2"], ["below"]], [["above", "n1"], ["added"], ["n2", "below"]]),
  ],
  ["an insertion whose both neighbours main replaced", merged(INSERTION, ["added"], [["ABOVE"], ["BELOW"]])],
  [
    "the same edit moved to a repeated block after main shifted the file",
    {
      base: blocks("1", "1"),
      rated: blocks("2", "1"),
      baseNow: file(lines("# header", ...block("1"), ...block("1"), ...block("0"))),
      now: file(lines("# header", ...block("1"), ...block("2"), ...block("0"))),
    },
  ],
  [
    // Either copy could be the original, so Git cannot say the edit stayed where it was.
    "main duplicating the edited block",
    {
      base: file(lines("start", ...block("1"), "end")),
      rated: file(lines("start", ...block("2"), "end")),
      baseNow: file(lines("start", ...block("1"), ...block("1"), "end")),
      now: file(lines("start", ...block("2"), ...block("1"), "end")),
    },
  ],
  [
    "main editing a file the PR deletes",
    { base: { ...file("a\n"), old: "x\n" }, rated: file("a\n"), baseNow: { ...file("a\n"), old: "y\n" }, now: file("a\n") },
  ],
];
