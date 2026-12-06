import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkInventory } from "./rework-inventory";

const HEAD = "0edc4ba5f2c1d9e8a7b6c5d4e3f2a1b0c9d8e7f6";
const OLD_HEAD = "4aff76d6b7ab47bd9c30970bc2dd03e7957a5982";
const KEY = "k7f3a";

const DEFAULT_VARIANTS = `
  - \`Preacher_Curl\` ↔ \`Spider_Curl\`
  - \`EZ-Bar_Skullcrusher\` ↔ \`Incline_Barbell_Triceps_Extension\`
  - a bar-only pair stays apart (\`Barbell_Curl\`, \`EZ-Bar_Curl\`)`;

// Shaped like the round-6 inventory on #50, the one rework there that the next round passed.
const finding = (n: number, variants = DEFAULT_VARIANTS) => `### Finding ${n}: bar-on-bench Exercises needing different bars

- **Rule:** two Exercises have the same Equipment when they need the same categories and can share a bar.
- **Enumerated by:** \`bun scripts/pairs.ts --barbell-other\` over all 876 bundled Exercises
- **Found:** 6 pairs (12 directions)
- **Fixed:** 6 pairs
- **Variants:**${variants}
- **Tests:** \`src/domain/alternatives.test.ts\`
`;

const marker = (round: string, key: string, head: string) => `<!-- factory:rework round=${round} key=${key} head=${head} -->`;
const inventory = (round: string, head: string, sections: string[], key = KEY) =>
  `${marker(round, key, head)}\n## Class inventory\n\n${sections.join("\n")}`;
const sections = (...ids: number[]) => ids.map((id) => finding(id));

const check = (comments: string[], findings = 1, round = "6", key = KEY, head = HEAD) =>
  checkInventory({ comments, round, key, head, findings });

describe("checkInventory: which comment answers this review attempt", () => {
  test("passes a complete inventory for the pushed head, round and key", () => {
    expect(check([inventory("6", HEAD, sections(1))])).toEqual([]);
  });

  test("asks for the comment when the round has none, even with other rounds' inventories", () => {
    const problems = check([inventory("5", HEAD, sections(1)), "<!-- factory:review round=6 -->\nBlocking"]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`round=6 key=${KEY} head=<sha>`);
  });

  test("an earlier attempt's inventory for the same round, head and finding count answers nothing (a tt-rereview round 1)", () => {
    const earlierAttempt = inventory("1", HEAD, sections(1, 2), "attempt-one");
    const problems = check([earlierAttempt], 2, "1", "attempt-two");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("round=1 key=attempt-two head=<sha>");
    expect(check([earlierAttempt, inventory("1", HEAD, sections(1, 2), "attempt-two")], 2, "1", "attempt-two")).toEqual([]);
  });

  test("a comment without the key, or with the key of another position in the marker, answers nothing", () => {
    const keyless = `<!-- factory:rework round=6 head=${HEAD} -->\n${sections(1).join("\n")}`;
    expect(check([keyless])).toHaveLength(1);
    const embedded = inventory("6", HEAD, sections(1), `${KEY}x`);
    expect(check([embedded])).toHaveLength(1);
  });

  test("reads the newest comment for the attempt", () => {
    const stale = inventory("6", HEAD, [finding(1).replace("**Fixed:** 6", "**Fixed:** 3")]);
    expect(check([stale, inventory("6", HEAD, sections(1))])).toEqual([]);
    expect(check([inventory("6", HEAD, sections(1)), stale])).toEqual([
      "Finding 1: Found 6 but Fixed 3: fix every case, or dispute the rest on the PR",
    ]);
  });

  test("matches a round with spaces", () => {
    expect(
      checkInventory({ comments: [inventory("CI 1.2", HEAD, sections(1))], round: "CI 1.2", key: KEY, head: HEAD, findings: 1 }),
    ).toEqual([]);
  });
});

describe("checkInventory: the exact revision GitHub has", () => {
  test("an inventory for an older head means the rework was not pushed", () => {
    expect(check([inventory("6", OLD_HEAD, sections(1))])).toEqual([
      `the inventory names head ${OLD_HEAD}, but the PR head on GitHub is ${HEAD}: push the rework, then post or edit it`,
    ]);
  });

  test("a prefix of the pushed head is not the head", () => {
    for (const prefix of [HEAD.slice(0, 7), HEAD.slice(0, 12), HEAD.slice(0, 39)]) {
      const problems = check([inventory("6", prefix, sections(1))]);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain("full 40-character");
    }
  });

  test("a head spelled in capitals is the same commit", () => {
    expect(check([inventory("6", HEAD.toUpperCase(), sections(1))])).toEqual([]);
  });

  test("a head that is not a commit hash answers nothing", () => {
    expect(check([inventory("6", "HEAD", sections(1))])).toHaveLength(1);
    expect(check([inventory("6", "<pushed sha>", sections(1))])).toHaveLength(1);
  });
});

describe("checkInventory: one section for each Blocking finding", () => {
  const problemsFor = (ids: number[], count: number) => check([inventory("6", HEAD, sections(...ids))], count);

  test("the exact set 1..n in any order passes", () => {
    expect(problemsFor([1], 1)).toEqual([]);
    expect(problemsFor([1, 2, 3], 3)).toEqual([]);
    expect(problemsFor([3, 1, 2], 3)).toEqual([]);
  });

  test("a missing section is named", () => {
    expect(problemsFor([1, 3], 3)).toEqual(["no `### Finding 2` section: one per Blocking finding"]);
    expect(problemsFor([1, 2], 3)).toEqual(["no `### Finding 3` section: one per Blocking finding"]);
    expect(problemsFor([2, 3], 3)).toEqual(["no `### Finding 1` section: one per Blocking finding"]);
  });

  test("a repeated number does not stand in for a missing one", () => {
    expect(problemsFor([1, 1], 2)).toEqual([
      "`### Finding 1` appears twice: one section per Blocking finding",
      "no `### Finding 2` section: one per Blocking finding",
    ]);
    expect(problemsFor([1, 1, 3], 3)).toContain("no `### Finding 2` section: one per Blocking finding");
  });

  test("an extra or out-of-range section is rejected", () => {
    expect(problemsFor([1, 2, 3], 2)).toEqual(["`### Finding 3` matches no Blocking finding (there are 2)"]);
    expect(problemsFor([0, 1], 1)).toEqual(["`### Finding 0` matches no Blocking finding (there is 1)"]);
    expect(problemsFor([1, 2, 7], 2)).toEqual(["`### Finding 7` matches no Blocking finding (there are 2)"]);
  });

  test("a section without a number is rejected, and does not count toward the findings", () => {
    const bare = finding(1).replace("### Finding 1:", "### Finding:");
    expect(check([inventory("6", HEAD, [bare])])).toEqual([
      "a `### Finding` heading has no number: write `### Finding <n>: …` for finding n",
      "no `### Finding 1` section: one per Blocking finding",
    ]);
  });

  test("an inventory without Finding sections fails", () => {
    expect(check([inventory("6", HEAD, ["All fixed."])])).toEqual(["no `### Finding 1` section: one per Blocking finding"]);
  });

  test("a section's text ends at the next Finding heading, whatever its number", () => {
    const [one, two] = sections(1, 2);
    const brokenTwo = two.replace("- **Rule:**", "- **Why:**");
    expect(check([inventory("6", HEAD, [brokenTwo, one])], 2)).toEqual(["Finding 2: no `**Rule:**` (the broken rule, not the example)"]);
  });
});

describe("checkInventory: what each section must say", () => {
  test("the enumeration is a command, not a description", () => {
    const section = finding(1).replace(/\*\*Enumerated by:\*\*.*/, "**Enumerated by:** I checked the other Exercises");
    expect(check([inventory("6", HEAD, [section])])).toEqual([
      "Finding 1: `**Enumerated by:**` must give the command that listed every case, in backticks",
    ]);
  });

  test("asks for every field of a bare section", () => {
    expect(check([inventory("6", HEAD, ["### Finding 1: fixed the example\n\nChanged line 33."])])).toEqual([
      "Finding 1: no `**Rule:**` (the broken rule, not the example)",
      "Finding 1: `**Enumerated by:**` must give the command that listed every case, in backticks",
      "Finding 1: `**Found:**` must start with the number of cases the command listed",
      "Finding 1: `**Fixed:**` must start with the number of cases fixed",
      "Finding 1: `**Variants:**` needs at least 3 variants the reviewer did not name, each added as a test",
    ]);
  });
});

describe("checkInventory: Variants in every list form the brief allows", () => {
  const TOO_FEW = "Finding 1: `**Variants:**` needs at least 3 variants the reviewer did not name, each added as a test";
  const withVariants = (variants: string) => check([inventory("6", HEAD, [finding(1, variants)])]);

  const forms: Record<string, [string, string]> = {
    "dash bullets": ["\n  - one\n  - two\n  - three", "\n  - one\n  - two"],
    "star bullets": ["\n  * one\n  * two\n  * three", "\n  * one\n  * two"],
    "plus bullets": ["\n  + one\n  + two\n  + three", "\n  + one\n  + two"],
    "ordered items": ["\n  1. one\n  2. two\n  3. three", "\n  1. one\n  2. two"],
    "ordered items with a parenthesis": ["\n  1) one\n  2) two\n  3) three", "\n  1) one\n  2) two"],
    "ordered items that all say 1.": ["\n  1. one\n  1. two\n  1. three", "\n  1. one\n  1. two"],
    "four-space indent": ["\n    - one\n    - two\n    - three", "\n    - one\n    - two"],
    "tab indent": ["\n\t- one\n\t- two\n\t- three", "\n\t- one\n\t- two"],
    "bullets of mixed kinds": ["\n  - one\n  * two\n  + three", "\n  - one\n  * two"],
    "continuation lines under each item": [
      "\n  - one\n    carries on here\n  - two\n    and here\n  - three\n    and here",
      "\n  - one\n    carries on here\n  - two\n    and here",
    ],
    "a sub-list under an item (details, not more variants)": [
      "\n  - one\n    - detail a\n    - detail b\n  - two\n    1. detail\n  - three",
      "\n  - one\n    - detail a\n    - detail b\n    - detail c\n  - two",
    ],
    "blank lines between items (a loose list)": ["\n\n  - one\n\n  - two\n\n  - three", "\n\n  - one\n\n  - two"],
    "a lead-in on the label line": [" each one is a test\n  - one\n  - two\n  - three", " each one is a test\n  - one\n  - two"],
    "semicolons on the label line": [" one; two; three", " one; two"],
    "semicolons with a trailing one": [" one; two; three;", " one; two;"],
  };

  for (const [name, [enough, tooFew]] of Object.entries(forms)) {
    test(`${name}: three pass, two fail`, () => {
      expect(withVariants(enough)).toEqual([]);
      expect(withVariants(tooFew)).toEqual([TOO_FEW]);
    });
  }

  test("a label that is a plain paragraph, with the list right under it", () => {
    const section = (items: string) => finding(1).replace(/- \*\*Variants:\*\*[\s\S]*$/, `\n**Variants:**\n\n${items}\n`);
    expect(check([inventory("6", HEAD, [section("- one\n- two\n- three")])])).toEqual([]);
    expect(check([inventory("6", HEAD, [section("1. one\n2. two\n3. three")])])).toEqual([]);
    expect(check([inventory("6", HEAD, [section("- one\n- two")])])).toEqual([TOO_FEW]);
  });

  test("the list under a later field is not counted as Variants", () => {
    const section = finding(1, "\n  - one\n  - two").replace(
      "- **Tests:** `src/domain/alternatives.test.ts`",
      "- **Tests:**\n  - a\n  - b\n  - c",
    );
    expect(check([inventory("6", HEAD, [section])])).toEqual([TOO_FEW]);
  });

  test("an empty item is not a variant", () => {
    expect(withVariants("\n  - one\n  - two\n  -\n")).toEqual([TOO_FEW]);
  });

  test("the list under another finding's Variants is not borrowed", () => {
    const [one, two] = [finding(1, "\n  - a\n  - b"), finding(2)];
    expect(check([inventory("6", HEAD, [one, two])], 2)).toEqual([TOO_FEW]);
  });

  test("CRLF line endings read the same", () => {
    const crlf = inventory("6", HEAD, sections(1)).replace(/\n/g, "\r\n");
    expect(check([crlf])).toEqual([]);
  });
});

describe("rework-inventory.ts on a PR", () => {
  const script = join(import.meta.dir, "rework-inventory.ts");
  const bin = mkdtempSync(join(tmpdir(), "tt-inventory-gh-"));
  const comments = (bodies: string[]) => JSON.stringify([bodies.map((body) => ({ body }))]);
  // A `gh` that answers the two calls the script makes: the PR's head, and every page of its comments.
  const fakeGh = (head: string, bodies: string[]) => {
    const file = join(bin, "gh");
    writeFileSync(
      file,
      `#!/bin/sh\ncase "$*" in\n  *"pr view"*) echo '{"headRefOid":"${head}"}' ;;\n  *"api --paginate --slurp"*) cat <<'JSON'\n${comments(bodies)}\nJSON\n  ;;\n  *) echo "unexpected gh $*" >&2; exit 1 ;;\nesac\n`,
    );
    chmodSync(file, 0o755);
  };
  const run = (...args: string[]) => {
    const result = Bun.spawnSync(["bun", script, ...args], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    return { code: result.exitCode, out: JSON.parse(result.stdout.toString()) as { ok: boolean; problems: string[]; head: string } };
  };

  test("reads GitHub's head and prints it with the verdict", () => {
    fakeGh(HEAD, [inventory("1", HEAD, sections(1, 2), KEY)]);
    expect(run("84", "1", "2", KEY)).toEqual({ code: 0, out: { ok: true, problems: [], head: HEAD } });
  });

  test("a rework that was not pushed is not ok, whatever the comment says about the finding count", () => {
    fakeGh(OLD_HEAD, [inventory("1", HEAD, sections(1, 2), KEY)]);
    const { code, out } = run("84", "1", "2", KEY);
    expect(code).toBe(0);
    expect(out.ok).toBe(false);
    expect(out.head).toBe(OLD_HEAD);
  });

  test("the finding count and the key are required", () => {
    fakeGh(HEAD, []);
    expect(Bun.spawnSync(["bun", script, "84", "1"], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } }).exitCode).not.toBe(0);
  });
});
