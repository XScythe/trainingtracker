// Part of `bun run guards`: code names things with GLOSSARY.md's terms, never the words a term lists under _Avoid_.
// Reads every script file in app/, src/ and tests/ with the TypeScript parser and checks the names the code declares
// (variables, functions, parameters, types, classes, properties, methods), never names it only uses, so a library's API
// is never a finding. A name is split into words (`dislikedExercises` → disliked, exercise) and fails when it holds an
// avoided word or phrase that is not part of a glossary term (`workoutTemplateId` holds the term Workout Template, so it
// passes; `workoutId` fails). A `// glossary-ok: <reason>` comment on the line or the one above lets one name through.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const SCANNED = ["app", "src", "tests"];
const GLOSSARY = "GLOSSARY.md";

/**
 * Single avoided words that code also uses in their everyday sense (`max`, `colorScheme`, `logs`, haptic `feedback`), so
 * the guard leaves them to review. Phrases (`giant set`, `rest week`) and the other single words are always checked.
 */
const ORDINARY = new Set(
  (
    "alias best category day dump feedback gym hidden integration lift line lint location log max measurement metric mode " +
    "objective plan protocol rule run scheme split style target tip training warning"
  ).split(" "),
);

/** The lowercase words of a name or phrase, singular: `e1RMByDay` → e, 1, rm, by, day. */
const words = (name: string): string[] =>
  name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-zA-Z])(\d)|(\d)([a-zA-Z])/g, "$1$3 $2$4")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));

/** The glossary's terms and the phrases it says to avoid, each as words. */
export const glossaryWords = (markdown: string): { terms: string[][]; avoided: { phrase: string; words: string[] }[] } => ({
  terms: [...markdown.matchAll(/^\*\*(.+?)\*\*:/gm)].map((m) => words(m[1])),
  avoided: [...markdown.matchAll(/^_Avoid_:(.+)$/gm)]
    .flatMap((m) => m[1].split(","))
    .map((phrase) => ({ phrase: phrase.trim(), words: words(phrase) }))
    .filter((a) => a.words.length > 1 || (a.words.length === 1 && !ORDINARY.has(a.words[0]))),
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
  ts.isFunctionDeclaration,
  ts.isParameter,
  ts.isInterfaceDeclaration,
  ts.isTypeAliasDeclaration,
  ts.isClassDeclaration,
  ts.isEnumDeclaration,
  ts.isEnumMember,
  ts.isPropertySignature,
  ts.isPropertyDeclaration,
  ts.isMethodDeclaration,
  ts.isMethodSignature,
  ts.isPropertyAssignment,
  ts.isBindingElement,
];

/** The declared names in a source file that hold an avoided phrase, with their 1-based lines. */
export const avoidedNames = (
  file: string,
  source: string,
  glossary: ReturnType<typeof glossaryWords>,
): { name: string; phrase: string; line: number }[] => {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const lines = source.split("\n");
  const found: { name: string; phrase: string; line: number }[] = [];
  const visit = (node: ts.Node) => {
    const name = (node as { name?: ts.Node }).name;
    // A binding element's name is the local it declares (`{ b: a }` declares a).
    const declared = name && ts.isIdentifier(name) && DECLARES.some((is) => is(node));
    if (declared) {
      const phrase = avoidedIn(name.text, glossary);
      const line = sf.getLineAndCharacterOfPosition(name.getStart(sf)).line + 1;
      if (phrase && !/\/\/ glossary-ok: \S/.test(`${lines[line - 2] ?? ""}\n${lines[line - 1]}`))
        found.push({ name: name.text, phrase, line });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
};

const glossaryProblems = (root: string): string[] => {
  if (!fs.existsSync(path.join(root, GLOSSARY))) return [];
  const glossary = glossaryWords(fs.readFileSync(path.join(root, GLOSSARY), "utf8"));
  const files = SCANNED.filter((dir) => fs.existsSync(path.join(root, dir))).flatMap((dir) =>
    fs.readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" }).map((f) => path.posix.join(dir, f.replaceAll("\\", "/"))),
  );
  const problems: string[] = [];
  for (const file of files.sort()) {
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    for (const { name, phrase, line } of avoidedNames(file, fs.readFileSync(path.join(root, file), "utf8"), glossary)) {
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
