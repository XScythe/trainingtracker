import { describe, expect, test } from "bun:test";
import { checkPrBody } from "./pr-body-check";

const good = `Touches factory/: adds a check.

Closes #4

## Summary

\`\`\`text
check
\`\`\`

## Evidence

- **Before:** test fails.
  **After:** test passes.

## Merge Danger

**Door:** two-way

**Blast Radius:** factory
`;

describe("checkPrBody", () => {
  test("passes a body that follows the template", () => {
    expect(checkPrBody({ body: good, branch: "factory/issue-4-units", files: ["factory/x.ts"] })).toEqual([]);
  });

  test("asks a ticket PR for Closes #n of its branch's issue", () => {
    const problems = checkPrBody({ body: good.replace("Closes #4", ""), branch: "factory/issue-4-units", files: [] });
    expect(problems).toEqual(["a ticket PR links its issue: add `Closes #4`"]);
  });

  test("lets a factory PR without a ticket go without Closes", () => {
    expect(checkPrBody({ body: good.replace("Closes #4", ""), branch: "factory/retro-2026-12-04", files: ["factory/x.ts"] })).toEqual([]);
  });

  test("asks for the touched area in the actual first line, even after a Closes line", () => {
    const body = `Closes #4\n\nTouches .github/ CI.\n${good.split("\n").slice(3).join("\n")}`;
    const problems = checkPrBody({ body, branch: "factory/issue-4-units", files: [".github/workflows/x.yml", "src/a.ts"] });
    expect(problems).toEqual(["touches CI (.github/workflows/x.yml), so the body's first line (the text above `## Summary`) must say so"]);
  });

  test("accepts only Closes, not Fixes or Resolves", () => {
    const problems = checkPrBody({ body: good.replace("Closes #4", "Fixes #4"), branch: "factory/issue-4-units", files: [] });
    expect(problems).toEqual(["a ticket PR links its issue: add `Closes #4`"]);
  });

  test("a scripts-only package.json edit needs no dependency disclosure", () => {
    const base = '{"scripts":{"a":"1"},"dependencies":{"x":"1"}}';
    const head = '{"scripts":{"a":"2"},"dependencies":{"x":"1"}}';
    const body = good.replace("Touches factory/: adds a check.", "Touches factory/.");
    expect(checkPrBody({ body, branch: "factory/x", files: ["factory/a.ts", "package.json"], packageJson: { base, head } })).toEqual([]);
  });

  test("a real dependency change needs disclosure in the first line", () => {
    const base = '{"dependencies":{"x":"1"}}';
    const head = '{"dependencies":{"x":"2"}}';
    const problems = checkPrBody({ body: good, branch: "factory/x", files: ["factory/a.ts", "package.json"], packageJson: { base, head } });
    expect(problems).toEqual(["changes dependencies in package.json, so the body's first line (the text above `## Summary`) must say so"]);
    const ok = good.replace("adds a check", "bumps dependencies");
    expect(checkPrBody({ body: ok, branch: "factory/x", files: ["package.json"], packageJson: { base, head } })).toEqual([]);
  });

  test("a bun.lock change needs the first line to say dependencies or bun.lock, not just package.json", () => {
    const body = good.replace("Touches factory/: adds a check.", "Touches factory/ and package.json.");
    expect(checkPrBody({ body, branch: "factory/x", files: ["factory/a.ts", "bun.lock"] })).toHaveLength(1);
    const ok = good.replace("adds a check", "bumps dependencies");
    expect(checkPrBody({ body: ok, branch: "factory/x", files: ["factory/a.ts", "bun.lock"] })).toEqual([]);
  });

  test("treats the app data API's schema as the schema", () => {
    const problems = checkPrBody({ body: good, branch: "factory/issue-4-units", files: ["factory/x.ts", "src/data/schema.ts"] });
    expect(problems).toEqual([
      "touches the schema or migrations (src/data/schema.ts), so the body's first line (the text above `## Summary`) must say so",
    ]);
  });

  test("names each missing template part", () => {
    const problems = checkPrBody({ body: "Just a description.", branch: "factory/x", files: [] });
    expect(problems).toHaveLength(7); // 6 template parts plus the missing ticket link
  });
});

describe("ticket link", () => {
  const noClose = good.replace("Touches factory/: adds a check.\n\nCloses #4\n", "Adds a doc.\n");
  test("a PR outside the factory with no ticket branch must link a ticket or say why not", () => {
    expect(checkPrBody({ body: noClose, branch: "docs/x", files: ["docs/x.md"] })).toEqual([
      "links no ticket: add `Closes #n`, or a `No ticket: <reason>` line for a chore nobody filed a ticket for",
    ]);
  });
  test("Closes #n or a No ticket line satisfies it", () => {
    expect(
      checkPrBody({ body: noClose.replace("Adds a doc.", "Adds a doc.\n\nCloses #9"), branch: "docs/x", files: ["docs/x.md"] }),
    ).toEqual([]);
    expect(
      checkPrBody({
        body: noClose.replace("Adds a doc.", "Adds a doc.\n\nNo ticket: asked for in chat"),
        branch: "docs/x",
        files: ["docs/x.md"],
      }),
    ).toEqual([]);
  });
  test("factory changes and dependabot bumps need no ticket", () => {
    const factoryBody = noClose.replace("Adds a doc.", "Touches factory/.");
    expect(checkPrBody({ body: factoryBody, branch: "x", files: ["factory/a.ts"] })).toEqual([]);
    expect(checkPrBody({ body: noClose, branch: "dependabot/npm/x", files: ["docs/x.md"] })).toEqual([]);
  });
});
