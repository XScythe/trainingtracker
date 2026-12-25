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
    "cat <<'EOF' | grep x\nbody\nEOF",
    "cat <<'EOF' > notes.md\nbody\nEOF\ngrep x notes.md",
    "bash <<'EOF'\ngrep x file\nEOF",
    "cat <<'EOF' | sh\ngrep x file\nEOF",
  ])("grep is pointed at rg: %s", (command) => {
    expect(rgHint(command)).toContain("rg");
  });

  test.each([
    "rg -n Session src",
    "git grep -n Session",
    "echo 'grep -r is banned'",
    "bun run typecheck",
    "pgrep -f node",
    "python3 - <<'EOF'\ntext = '''\ngrep x file\n'''\nEOF",
    "cat > a.md <<EOF && cat > b.md <<-'END'\ngrep one\nEOF\n\tgrep two\n\tEND",
  ])("anything else is left alone: %s", (command) => {
    expect(rgHint(command)).toBeNull();
  });
});
