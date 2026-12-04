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
    expect(checkPrBody({ body: good.replace("Closes #4", ""), branch: "factory/retro-2026-12-04", files: [] })).toEqual([]);
  });

  test("asks for the touched area in the first line, skipping a leading Closes line", () => {
    const body = `Closes #4\n\nAdds the units step.\n${good.split("\n").slice(3).join("\n")}`;
    const problems = checkPrBody({ body, branch: "factory/issue-4-units", files: [".github/workflows/x.yml", "src/a.ts"] });
    expect(problems).toEqual(["touches CI (.github/workflows/x.yml), so the body's first line must say so"]);
  });

  test("treats the app data API's schema as the schema", () => {
    const problems = checkPrBody({ body: good, branch: "factory/issue-4-units", files: ["factory/x.ts", "src/data/schema.ts"] });
    expect(problems).toEqual(["touches the schema or migrations (src/data/schema.ts), so the body's first line must say so"]);
  });

  test("names each missing template part", () => {
    const problems = checkPrBody({ body: "Just a description.", branch: "factory/x", files: [] });
    expect(problems).toHaveLength(6);
  });
});
