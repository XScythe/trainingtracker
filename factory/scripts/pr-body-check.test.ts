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

describe("ticket link forms", () => {
  const rest = good.split("\n").slice(3).join("\n"); // from `## Summary` on
  const body = (top: string) => `Adds a doc.\n\n${top}\n${rest}`;
  const missing = ["links no ticket: add `Closes #n`, or a `No ticket: <reason>` line for a chore nobody filed a ticket for"];
  const check = (top: string, branch = "docs/x", extra: Partial<Parameters<typeof checkPrBody>[0]> = {}) =>
    checkPrBody({ body: body(top), branch, files: ["docs/x.md"], ...extra });

  const invalid: [string, string][] = [
    ["a blank No ticket: right above a heading", "No ticket:"],
    ["a blank No ticket: with trailing spaces above a heading", "No ticket:   "],
    ["a blank No ticket: with a trailing tab", "No ticket:\t"],
    ["a blank No ticket: then a blank line, then a heading", "No ticket:\n"],
    ["a blank No ticket: with CRLF line ends", "No ticket:\r\n"],
    ["the template placeholder left in", "No ticket: <reason>"],
    ["No ticket inside an HTML comment", "<!-- No ticket: chore -->"],
    ["No ticket inside inline code", "`No ticket: chore`"],
    ["a historical mention in prose", "Before this, #65 closes #73 only so the body had a link."],
    ["negated prose", "This does not close #12."],
    ["negated prose with closes", "Nothing here closes #12 yet."],
    ["Closes inside an HTML comment", "<!-- Closes #12 -->"],
    ["Closes inside a multi-line HTML comment", "<!--\nCloses #12\n-->"],
    ["Closes after an unclosed HTML comment", "<!-- draft\nCloses #12"],
    ["Closes inside inline code", "`Closes #12`"],
    ["Closes inside a fenced code block", "```\nCloses #12\n```"],
    ["Closes with trailing prose", "Closes #12 once the follow-up lands"],
    ["Closes with no number", "Closes #"],
    ["Fixes is not the factory's keyword", "Fixes #12"],
  ];
  for (const [name, top] of invalid) {
    test(`rejects ${name}`, () => {
      expect(check(top)).toEqual(missing);
    });
  }

  const valid: [string, string][] = [
    ["Closes #n", "Closes #12"],
    ["lower-case closes", "closes #12"],
    ["Closes: #n", "Closes: #12"],
    ["a bullet Closes", "- Closes #12"],
    ["Closes with a full stop", "Closes #12."],
    ["an indented Closes with trailing spaces", "  Closes #12  "],
    ["Closes after a closed HTML comment", "<!-- note -->\nCloses #12"],
    ["a No ticket line with its reason", "No ticket: asked for in chat"],
    ["a bullet No ticket line", "- No ticket: typo fix"],
    ["No ticket with CRLF line ends", "No ticket: typo fix\r\n"],
  ];
  for (const [name, top] of valid) {
    test(`accepts ${name}`, () => {
      expect(check(top)).toEqual([]);
    });
  }

  test("a numbered branch needs its own number on a Closes line", () => {
    expect(check("Closes #12", "factory/issue-12-units")).toEqual([]);
    expect(check("Closes #13", "factory/issue-12-units")).toEqual(["a ticket PR links its issue: add `Closes #12`"]);
    expect(check("Work on #12 closes #12 later", "factory/issue-12-units")).toEqual(["a ticket PR links its issue: add `Closes #12`"]);
    expect(check("<!-- Closes #12 -->", "factory/issue-12-units")).toEqual(["a ticket PR links its issue: add `Closes #12`"]);
    // A numbered branch cannot get out of its link with No ticket.
    expect(check("No ticket: none", "factory/issue-12-units")).toEqual(["a ticket PR links its issue: add `Closes #12`"]);
  });

  test("in PR mode, a Closes line GitHub does not link is no link", () => {
    expect(check("Closes #12", "docs/x", { githubCloses: [] })).toEqual(missing);
    expect(check("Closes #12", "docs/x", { githubCloses: ["12"] })).toEqual([]);
    expect(check("Closes #12", "factory/issue-12-units", { githubCloses: ["7"] })).toEqual([
      "a ticket PR links its issue: add `Closes #12`",
    ]);
  });

  test("exemptions: a factory file, a factory file renamed away, or a dependabot branch needs no link", () => {
    expect(
      checkPrBody({ body: body("No ticket:").replace("Adds a doc.", "Touches factory/."), branch: "x", files: ["factory/a.ts"] }),
    ).toEqual([]);
    expect(
      checkPrBody({ body: body("").replace("Adds a doc.", "Moves a factory doc."), branch: "x", files: ["factory/a.md", "docs/a.md"] }),
    ).toEqual([]);
    expect(checkPrBody({ body: body(""), branch: "dependabot/npm_and_yarn/x", files: ["docs/x.md"] })).toEqual([]);
  });
});
