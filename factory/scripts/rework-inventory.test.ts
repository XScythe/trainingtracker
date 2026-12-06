import { describe, expect, test } from "bun:test";
import { checkInventory } from "./rework-inventory";

const HEAD = "0edc4ba5f2c1d9e8a7b6c5d4e3f2a1b0c9d8e7f6";

// Shaped like the round-6 inventory on #50, the one rework there that the next round passed.
const finding = (n: number) => `### Finding ${n}: bar-on-bench Exercises needing different bars

- **Rule:** two Exercises have the same Equipment when they need the same categories and can share a bar.
- **Enumerated by:** \`bun scripts/pairs.ts --barbell-other\` over all 876 bundled Exercises
- **Found:** 6 pairs (12 directions)
- **Fixed:** 6 pairs
- **Variants:**
  - \`Preacher_Curl\` ↔ \`Spider_Curl\`
  - \`EZ-Bar_Skullcrusher\` ↔ \`Incline_Barbell_Triceps_Extension\`
  - a bar-only pair stays apart (\`Barbell_Curl\`, \`EZ-Bar_Curl\`)
- **Tests:** \`src/domain/alternatives.test.ts\`
`;

const inventory = (round: string, head: string, ...sections: string[]) =>
  `<!-- factory:rework round=${round} head=${head.slice(0, 7)} -->\n## Class inventory\n\n${sections.join("\n")}`;

const check = (comments: string[], findings?: number, round = "6") => checkInventory({ comments, round, head: HEAD, findings });

describe("checkInventory", () => {
  test("passes a complete inventory for the pushed head", () => {
    expect(check([inventory("6", HEAD, finding(1))], 1)).toEqual([]);
  });

  test("asks for the comment when the round has none, even with other rounds' inventories", () => {
    const problems = check([inventory("5", HEAD, finding(1)), "<!-- factory:review round=6 -->\nBlocking"]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("round=6 head=<sha>");
  });

  test("an inventory for an older head means the rework was not pushed", () => {
    const problems = check([inventory("6", "4aff76d6b7ab47bd9c30970bc2dd03e7957a5982", finding(1))], 1);
    expect(problems).toEqual(["the inventory names head 4aff76d, but the PR head is 0edc4ba5f2c1: push the rework, then post or edit it"]);
  });

  test("needs one Finding section per Blocking finding", () => {
    expect(check([inventory("6", HEAD, finding(1))], 2)).toEqual([
      "the inventory has 1 `### Finding` sections for 2 Blocking findings: one per finding",
    ]);
    expect(check([inventory("6", HEAD, finding(1), finding(2))], 2)).toEqual([]);
  });

  test("reads the newest comment for the round", () => {
    const stale = inventory("6", HEAD, finding(1).replace("**Fixed:** 6", "**Fixed:** 3"));
    expect(check([stale, inventory("6", HEAD, finding(1))], 1)).toEqual([]);
    expect(check([inventory("6", HEAD, finding(1)), stale], 1)).toEqual([
      "Finding section 1: Found 6 but Fixed 3: fix every case, or dispute the rest on the PR",
    ]);
  });

  test("matches a round with spaces, as CI fixes name theirs", () => {
    expect(checkInventory({ comments: [inventory("CI 1.2", HEAD, finding(1))], round: "CI 1.2", head: HEAD })).toEqual([]);
  });

  test("the enumeration is a command, not a description", () => {
    const section = finding(1).replace(/\*\*Enumerated by:\*\*.*/, "**Enumerated by:** I checked the other Exercises");
    expect(check([inventory("6", HEAD, section)])).toEqual([
      "Finding section 1: `**Enumerated by:**` must give the command that listed every case, in backticks",
    ]);
  });

  test("asks for every field of a bare section", () => {
    const problems = check([inventory("6", HEAD, "### Finding 1: fixed the example\n\nChanged line 33.")]);
    expect(problems).toEqual([
      "Finding section 1: no `**Rule:**` (the broken rule, not the example)",
      "Finding section 1: `**Enumerated by:**` must give the command that listed every case, in backticks",
      "Finding section 1: `**Found:**` must start with the number of cases the command listed",
      "Finding section 1: `**Fixed:**` must start with the number of cases fixed",
      "Finding section 1: `**Variants:**` needs at least 3 variants the reviewer did not name, each added as a test",
    ]);
  });

  test("counts variants inline or nested, and only nested items under Variants", () => {
    const twoNested = finding(1).replace("  - a bar-only pair stays apart (`Barbell_Curl`, `EZ-Bar_Curl`)\n", "");
    expect(check([inventory("6", HEAD, twoNested)])).toEqual([
      "Finding section 1: `**Variants:**` needs at least 3 variants the reviewer did not name, each added as a test",
    ]);
    const inline = finding(1).replace(/\*\*Variants:\*\*\n(?: {2}- .*\n)+/, "**Variants:** var helpers; async helpers; class statics\n");
    expect(check([inventory("6", HEAD, inline)])).toEqual([]);
  });

  test("an inventory without Finding sections fails", () => {
    expect(check([inventory("6", HEAD, "All fixed.")])).toEqual(["the inventory has no `### Finding` section"]);
  });
});
