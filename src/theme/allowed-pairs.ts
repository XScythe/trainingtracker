// test-inputs: docs/design
// For tests: the style guide's table of allowed text and background pairs, and the color each class stands for.
import fs from "node:fs";
import path from "node:path";
import { colors } from "./index";

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "../..", file), "utf8");

const pairs = (read("docs/design/style-guide.md").split("\n### Allowed text and background pairs\n")[1]?.split("\n#")[0] ?? "")
  .split("\n")
  .filter((line) => line.startsWith("| `"))
  .flatMap((line) => {
    const [text = "", backgrounds = "", sizes = ""] = line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.replaceAll("`", "").trim());
    return backgrounds.split(", ").map((background) => ({ text, background, sizes }));
  });

/** The temporary classes of global.css, by the token each draws in. */
const legacy = new Map(
  [...read("global.css").matchAll(/\n {2}\.([\w-]+) \{\n[^}]*theme\("colors\.([\w-]+)"\)/g)].map(([, name = "", token = ""]) => [
    name,
    token,
  ]),
);

/** The token `classes` paint `prefix` (`text`, `bg`) in, if any of them names a color. */
export const tokenOf = (classes: string[], prefix: "text" | "bg"): string | undefined => {
  for (const name of classes) {
    if (!name.startsWith(`${prefix}-`)) continue;
    // Let through or not, it is judged as the colour it is.
    const token = legacy.get(name) ?? name.slice(prefix.length + 1).replace(/\/\d+$/, "");
    if (token in colors) return token;
  }
  return undefined;
};

/** The guide's "large": `heading` size and up in the display font. */
export const isLarge = (classes: string[]): boolean =>
  classes.includes("font-display") && ["text-heading", "text-title", "text-timer", "text-display"].some((size) => classes.includes(size));

export const allows = (text: string, background: string, large: boolean): boolean =>
  pairs.some((pair) => pair.text === text && pair.background === background && (pair.sizes === "any" || large));
