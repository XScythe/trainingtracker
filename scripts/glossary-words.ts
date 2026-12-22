// Part of `bun run guards`: code names things with GLOSSARY.md's terms, never the words a term lists under _Avoid_.
// Reads every script file in app/, src/ and tests/ (Git's view: tracked, or untracked and not ignored) with the TypeScript
// parser and checks the names the code declares, never names it only uses, so a library's API is never a finding. A name
// is split into singular words (`dislikedExercises` → disliked, exercise) and fails when it holds an avoided word or phrase
// that is not part of a glossary term (`workoutTemplateId` holds the term Workout Template, so it passes; `workoutId`
// fails). A `// glossary-ok: <reason>` line comment on the name's line or the one above lets that name through.
//
// Declared names: variables, destructured locals, functions and function expressions, parameters, type parameters,
// classes and class expressions, interfaces, type aliases, enums and their members, namespaces, and the properties,
// methods, getters and setters of classes, interfaces, type literals and object literals, including `#private` ones and
// shorthand properties. Not checked: quoted or computed member names (`"Workout Name": …`, `[key]`), which are usually
// another system's names, such as an Import Source's columns; names in strings, comments and file names.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { cleanFiles } from "./clean-files";
import { sourceFiles } from "./source-files";

const SCANNED = ["app", "src", "tests"];
const GLOSSARY = "GLOSSARY.md";

/** One word in its singular form: entries → entry, matches → match, aliases → alias, PBs → pb; alias and status stay. */
const singular = (w: string): string => {
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(?:ch|sh|x|ss|us|as)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 2 && w.endsWith("s") && !/(?:ss|us|is|as)$/.test(w)) return w.slice(0, -1);
  return w;
};

/** The lowercase singular words of a name or phrase: `e1RMsByDay` → e, 1, rm, by, day; `today's workout` → today, workout. */
const words = (name: string): string[] =>
  name
    .replaceAll("'", "")
    // An acronym's plural (`RPEs`, `PBs`) is one word, not `RP` and `Es`.
    .replace(/([A-Z]{2,})s(?=[^a-z]|$)/g, "$1")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-zA-Z])(\d)|(\d)([a-zA-Z])/g, "$1$3 $2$4")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(singular);

/**
 * Single avoided words that code also uses in their everyday sense (`max`, `colorScheme`, `logs`, haptic `feedback`), so
 * the guard leaves them to review. Phrases (`giant set`, `rest week`) and the other single words are always checked.
 */
export const ORDINARY: ReadonlySet<string> = new Set(
  (
    "alias best category day dump feedback gym hidden integration lift line lint location log max measurement metric mode " +
    "objective plan protocol rule run scheme split style target tip training warning"
  )
    .split(" ")
    .flatMap(words),
);

/** The glossary's terms and the phrases it says to avoid, each as words. */
export const glossaryWords = (markdown: string): { terms: string[][]; avoided: { phrase: string; words: string[] }[] } => ({
  terms: [...markdown.matchAll(/^\*\*(.+?)\*\*:/gm)].map((m) => words(m[1] ?? "")),
  avoided: [...markdown.matchAll(/^_Avoid_:(.+)$/gm)]
    .flatMap((m) => (m[1] ?? "").split(","))
    .map((phrase) => ({ phrase: phrase.trim(), words: words(phrase) }))
    .filter((a) => a.words.length > 1 || (a.words.length === 1 && !ORDINARY.has(a.words[0] ?? ""))),
});

const at = (haystack: string[], needle: string[]): number[] =>
  haystack.flatMap((_, i) => (needle.every((w, j) => haystack[i + j] === w) ? [i] : []));

/** The avoided phrase a declared name holds outside every glossary term, if any. */
const avoidedIn = (name: string, glossary: ReturnType<typeof glossaryWords>): string | undefined => {
  const nameWords = words(name);
  const inTerm = new Set<number>();
  for (const term of glossary.terms) for (const i of at(nameWords, term)) for (let j = 0; j < term.length; j++) inTerm.add(i + j);
  return glossary.avoided.find((a) => at(nameWords, a.words).some((i) => a.words.some((_, j) => !inTerm.has(i + j))))?.phrase;
};

const DECLARES = [
  ts.isVariableDeclaration,
  ts.isBindingElement,
  ts.isFunctionDeclaration,
  ts.isFunctionExpression,
  ts.isParameter,
  ts.isTypeParameterDeclaration,
  ts.isClassDeclaration,
  ts.isClassExpression,
  ts.isInterfaceDeclaration,
  ts.isTypeAliasDeclaration,
  ts.isEnumDeclaration,
  ts.isEnumMember,
  ts.isModuleDeclaration,
  ts.isPropertySignature,
  ts.isPropertyDeclaration,
  ts.isPropertyAssignment,
  ts.isShorthandPropertyAssignment,
  ts.isMethodDeclaration,
  ts.isMethodSignature,
  ts.isGetAccessorDeclaration,
  ts.isSetAccessorDeclaration,
];

/** The 1-based lines holding a `// glossary-ok: <reason>` line comment: comment trivia only, never text in a string. */
const exemptLines = (sf: ts.SourceFile): Set<number> => {
  const lines = new Set<number>();
  const text = sf.getFullText();
  const seen = new Set<number>();
  const note = (ranges: ts.CommentRange[] | undefined) => {
    for (const r of ranges ?? []) {
      if (seen.has(r.pos)) continue;
      seen.add(r.pos);
      if (r.kind === ts.SyntaxKind.SingleLineCommentTrivia && /^\/\/ glossary-ok: \S/.test(text.slice(r.pos, r.end))) {
        lines.add(sf.getLineAndCharacterOfPosition(r.pos).line + 1);
      }
    }
  };
  const visit = (node: ts.Node) => {
    note(ts.getLeadingCommentRanges(text, node.pos));
    note(ts.getTrailingCommentRanges(text, node.end));
    for (const child of node.getChildren(sf)) visit(child);
  };
  visit(sf);
  return lines;
};

/** The declared names in a source file that hold an avoided phrase, with their 1-based lines. */
export const avoidedNames = (
  file: string,
  source: string,
  glossary: ReturnType<typeof glossaryWords>,
): { name: string; phrase: string; line: number }[] => {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  let exempt: Set<number> | undefined;
  const found: { name: string; phrase: string; line: number }[] = [];
  const visit = (node: ts.Node) => {
    const name = (node as { name?: ts.Node }).name;
    // A binding element's name is the local it declares (`{ b: a }` declares a).
    if (name && (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) && DECLARES.some((is) => is(node))) {
      const phrase = avoidedIn(name.text.replace(/^#/, ""), glossary);
      const line = sf.getLineAndCharacterOfPosition(name.getStart(sf)).line + 1;
      exempt ??= phrase ? exemptLines(sf) : undefined;
      if (phrase && !exempt?.has(line) && !exempt?.has(line - 1)) found.push({ name: name.text, phrase, line });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
};

const glossaryProblems = (root: string): string[] => {
  if (!fs.existsSync(path.join(root, GLOSSARY))) return [];
  const markdown = fs.readFileSync(path.join(root, GLOSSARY), "utf8");
  const glossary = glossaryWords(markdown);
  const clean = cleanFiles("glossary-words", [markdown, fs.readFileSync(import.meta.path, "utf8")]);
  const problems: string[] = [];
  for (const file of sourceFiles(root, SCANNED)) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    if (clean?.has(file, source)) continue;
    const found = avoidedNames(file, source, glossary);
    if (found.length === 0) clean?.add(file, source);
    for (const { name, phrase, line } of found) {
      problems.push(
        `${file}:${line} \`${name}\` says "${phrase}", which ${GLOSSARY} lists under _Avoid_: name it with the glossary's term`,
      );
    }
  }
  return problems;
};

if (import.meta.main) {
  const problems = glossaryProblems(process.cwd());
  if (problems.length > 0) {
    console.error(problems.map((p) => `✗ ${p}`).join("\n"));
    process.exit(1);
  }
}
