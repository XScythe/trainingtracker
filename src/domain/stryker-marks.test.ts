// test-inputs: src/domain
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A Stryker comment names a mutator on a line, not one mutant, so a mark can hide mutants that the tests catch. Each mark
 * in the domain is listed here with every mutant it hides and why none can change behaviour. To add or move one, run
 * Stryker with the mark blanked and check that all of those mutants survive, then list it.
 */
interface Mark {
  file: string;
  mutator: string;
  /** The line under the comment, trimmed. */
  line: string;
  /** Every mutant of this mutator that starts on that line, as `code → replacement`. */
  hides: string[];
  why: string;
}

const inventory: Mark[] = [
  {
    file: "alternatives.ts",
    mutator: "MethodExpression",
    line: "categoriesOfRequirement(required(e))",
    hides: ["categoriesOfRequirement(…).filter(…) → categoriesOfRequirement(…)"],
    why: 'categoriesOfRequirement returns "bodyweight" only on its own, so bodyweight gets the key "bodyweight", not "body only"',
  },
  {
    file: "alternatives.ts",
    mutator: "StringLiteral",
    line: '(c) => c !== "bodyweight",',
    hides: ['"bodyweight" → ""'],
    why: 'no category is "", so the filter keeps "bodyweight", which is then the one key for bodyweight',
  },
  {
    file: "alternatives.ts",
    mutator: "StringLiteral",
    line: '"body only";',
    hides: ['"body only" → ""'],
    why: 'keys are only compared and searched for barbell and other, and no other key is ""',
  },
  {
    file: "exercise-metadata.ts",
    mutator: "ArrayDeclaration",
    line: "[]",
    hides: ['[] → ["Stryker was here"]'],
    why: "every Equipment category with tags has a first tag, so this branch never runs",
  },
  {
    file: "gym-profile.ts",
    mutator: "StringLiteral",
    line: 'atTwoDecimals(load, "lb") === atTwoDecimals(max, "lb")',
    hides: ['first "lb" → ""', 'second "lb" → ""'],
    why: 'kgToDisplay converts to lb for every unit but "kg"',
  },
  {
    file: "plates.ts",
    mutator: "BooleanLiteral",
    line: "return false;",
    hides: ["false → true"],
    why: "two stacks always differ in a count, so this line is never reached",
  },
  {
    file: "plates.ts",
    mutator: "ConditionalExpression",
    line: "size !== undefined",
    hides: ["size !== undefined → true"],
    why: "a stack has no more counts than there are sizes",
  },
  {
    file: "progression.ts",
    mutator: "ConditionalExpression",
    line: "s.rir !== null &&",
    hides: ["s.rir !== null → true"],
    why: "a null RIR compares as 0, below a target RIR of 0 or more plus the margin",
  },
  {
    file: "session-report.ts",
    mutator: "ArrayDeclaration",
    line: "const before = previous ? occurrencesOf(previous) : [];",
    hides: ['[] → ["Stryker was here"]'],
    why: "a string has no exerciseId, so it is a row of no Exercise",
  },
  {
    file: "session-report.ts",
    mutator: "ArrayDeclaration",
    line: "[now],",
    hides: ["[now] → []"],
    why: "current rows are read only without a previous row of the same Load Type, and `then` is one",
  },
  {
    file: "session-report.ts",
    mutator: "OptionalChaining",
    line: "amount: both?.amount?.verdict ?? null,",
    hides: ["both?.amount → both.amount", "both?.amount?.verdict → both?.amount.verdict"],
    why: "with both sides present, comparisonOf always compares the amounts",
  },
  {
    file: "session-report.ts",
    mutator: "LogicalOperator",
    line: "a.volumeKg === null ||",
    hides: ["a.volumeKg === null || b.volumeKg === null → a.volumeKg === null && b.volumeKg === null"],
    why: "both sides have one Load Type and body weight, so volume is unknown on both or neither",
  },
  {
    file: "session-report.ts",
    mutator: "ConditionalExpression",
    line: "b.volumeKg === null",
    hides: ["b.volumeKg === null → false"],
    why: "an unknown later volume means an unknown earlier one, which the left side has already settled",
  },
  {
    file: "superset.ts",
    mutator: "ConditionalExpression",
    line: "first.supersetId !== null",
    hides: ["first.supersetId !== null → true"],
    why: "slots run together only when they share a Superset id, so a run of two or more has one",
  },
  {
    file: "superset.ts",
    mutator: "OptionalChaining",
    line: "return blockSlots(blockOf(slotBlocks(slots), slotId).block).at(-1)?.id === slotId;",
    hides: ["at(-1)?.id → at(-1).id"],
    why: "a block has at least one slot",
  },
  {
    file: "superset.ts",
    mutator: "ConditionalExpression",
    line: "last === undefined ||",
    hides: ["last === undefined → false"],
    why: "two or more slots were found, so there is a last one",
  },
  {
    file: "warm-up.ts",
    mutator: "ArrayDeclaration",
    line: "[];",
    hides: ['[] → ["Stryker was here"]'],
    why: "an entry without a load is never below the working load, so it is never a step",
  },
];

/** Every Stryker comment of a source file, in any spelling. Only a one-line, one-mutator `disable next-line` has a mutator. */
function marksIn(source: string): { comment: string; mutator: string | null; line: string }[] {
  const lines = source.split("\n").map((l) => l.trim());
  return lines.flatMap((comment, i) => {
    if (!/Stryker\s+(disable|restore)/.test(comment)) return [];
    // The formatter keeps a comment on the line of a ternary's `?` or `:`.
    const narrow = /^(?:[?:] )?\/\/ Stryker disable next-line ([A-Za-z]+): \S/.exec(comment);
    const mutator = narrow?.[1] === "all" ? null : (narrow?.[1] ?? null);
    return [{ comment, mutator, line: lines[i + 1] ?? "" }];
  });
}

const domainSources = (readdirSync(__dirname, { recursive: true }) as string[]).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

describe("Stryker marks in the domain", () => {
  // Stryker runs the tests on rewritten copies of these files, where the lines under the marks are no longer as listed.
  it.skipIf(process.env.STRYKER_MUTATOR_WORKER)("are exactly the ones verified to hide only mutants that cannot change behaviour", () => {
    const found = domainSources.flatMap((file) =>
      marksIn(readFileSync(path.join(__dirname, file), "utf8")).map((m) => ({
        file,
        // An unreadable mark shows as its whole comment, so the failure names it.
        mutator: m.mutator ?? m.comment,
        line: m.line,
      })),
    );
    const order = (marks: { file: string; mutator: string; line: string }[]) =>
      marks.map(({ file, mutator, line }) => `${file} | ${mutator} | ${line}`).sort();
    expect(order(found)).toEqual(order(inventory));
  });

  it.each([
    "// Stryker disable next-line ArrayDeclaration: reason",
    "? // Stryker disable next-line ArrayDeclaration: reason",
    ": // Stryker disable next-line ArrayDeclaration: reason",
  ])("reads the mutator of %s", (comment) => {
    expect(marksIn(`${comment}\n  [];`)).toEqual([{ comment, mutator: "ArrayDeclaration", line: "[];" }]);
  });

  it.each([
    ["a block disable", "// Stryker disable ConditionalExpression: reason"],
    ["a restore", "// Stryker restore all"],
    ["two mutators on one comment", "// Stryker disable next-line ConditionalExpression,LogicalOperator: reason"],
    ["every mutator", "// Stryker disable next-line all: reason"],
    ["no reason", "// Stryker disable next-line ConditionalExpression"],
    ["a block comment", "/* Stryker disable next-line ConditionalExpression: reason */"],
    ["no space after the slashes", "//Stryker disable all"],
    ["a comment after code", "const x = 1; // Stryker disable next-line ConditionalExpression: reason"],
  ])("reads %s as a mark that no inventory entry can match", (_name, comment) => {
    expect(marksIn(`${comment}\nif (a) b();`)).toEqual([{ comment, mutator: null, line: "if (a) b();" }]);
  });
});
