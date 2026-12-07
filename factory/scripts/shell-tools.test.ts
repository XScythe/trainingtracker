import { describe, expect, test } from "bun:test";
import { rgHint } from "../../.claude/hooks/shell-tools";

describe("rgHint", () => {
  test.each([
    "grep -rn 'useSession' src",
    "grep -n Session src/data/sessions.ts",
    "egrep -ri 'a|b' app",
    "git log --oneline | grep -i fix",
    "ps aux | grep node",
    "cd app && grep -rl Session .",
    "ls; grep foo x",
    "echo $(grep -c x file)",
  ])("grep is pointed at rg: %s", (command) => {
    expect(rgHint(command)).toContain("rg");
  });

  test.each(["rg -n Session src", "git grep -n Session", "echo 'grep -r is banned'", "bun run typecheck", "pgrep -f node"])(
    "anything else is left alone: %s",
    (command) => {
      expect(rgHint(command)).toBeNull();
    },
  );
});
