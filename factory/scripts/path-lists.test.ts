import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import config from "../factory.json";
import { checkPrBody, FLAGGED_AREAS } from "./pr-body-check";
import { classifyReviewSize } from "./review-size";

// A path in one of these lists that matches no file protects nothing, and nothing else says so. After a rename, name the
// new path in the list and in this test's entry in factory/test-inputs.json.
const root = join(import.meta.dir, "../..");
const { protectedPaths } = config.autoMerge;
const { dangerPaths } = config.review.gate;
// Not in the repo today, and protected from the day it is added.
const ABSENT = ["eas.json"];
const listed = new Set([...protectedPaths, ...dangerPaths, ...FLAGGED_AREAS.flatMap((area) => area.paths)]);

describe("the paths the factory treats with more care", () => {
  test.each([...listed].filter((path) => !ABSENT.includes(path)))("%s exists", (path) => {
    expect(existsSync(join(root, path))).toBe(true);
  });

  test.each(["src/data/schema.ts", "src/data/backup.ts", "src/domain/backup.ts", "src/components/backupFiles.ts"])(
    "a one-line change to %s gets the full review",
    (path) => {
      const pr = { files: [{ path, status: "modified" }], complete: true, changedFiles: 1, changedLines: 1 };
      expect(classifyReviewSize(pr, { protectedPaths, lightMaxChangedLines: config.review.lightMaxChangedLines }).light).toBe(false);
    },
  );

  test.each(["src/data/backup.ts", "src/domain/backup.ts"])("a PR that changes %s must say so in its first line", (path) => {
    const problems = checkPrBody({ body: "Fixes a bug.\n\nCloses #4\n", branch: "fix/x", files: [path] });
    expect(problems.join("\n")).toContain(`touches the Backup format (${path})`);
  });
});
