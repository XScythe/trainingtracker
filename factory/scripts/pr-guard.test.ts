import { describe, expect, test } from "bun:test";
import { prGuardProblems } from "./pr-guard";

const guard = { maxDeletedFiles: 100, maxDeletedShare: 0.2, allowedAuthorEmails: ["factory@vps", "human@users.noreply.github.com"] };
const files = (n: number) => Array.from({ length: n }, (_, i) => `src/f${i}.ts`);

describe("prGuardProblems", () => {
  test("passes an ordinary PR by allowed authors", () => {
    expect(
      prGuardProblems(
        { deletedFiles: files(3), baseFileCount: 1955, authorEmails: ["factory@vps", "human@users.noreply.github.com"] },
        guard,
      ),
    ).toEqual([]);
  });

  test("blocks #43's shape: nearly every file deleted by a test fixture's commit", () => {
    const problems = prGuardProblems(
      { deletedFiles: files(1951), baseFileCount: 1955, authorEmails: ["factory@vps", "t@example.com"] },
      guard,
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]).toStartWith("deletes 1951 of 1955 files (100%)");
    expect(problems[1]).toContain("t@example.com");
  });

  test("blocks a deletion over the share even under the file count", () => {
    expect(prGuardProblems({ deletedFiles: files(30), baseFileCount: 100, authorEmails: [] }, guard)).toHaveLength(1);
  });

  test("allows an intended mass deletion, but still flags unknown authors", () => {
    expect(prGuardProblems({ deletedFiles: files(500), baseFileCount: 1000, authorEmails: ["t@t"] }, guard, true)).toEqual([
      "has commits by t@t, not an allowed author (factory.json prGuard.allowedAuthorEmails); a test or tool may have committed into the repo",
    ]);
  });
});
