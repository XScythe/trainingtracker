// PreToolUse hook for Bash: `grep` is turned away in favour of `rg`, which takes the same pattern and the flags agents
// use (-n -i -l -c -v -o -w -F -E) with the same meaning, skips what .gitignore lists (node_modules, android/), and is
// faster. Piped filters too: `… | rg x` behaves like `… | grep x`. `git grep` is fine. Exit 2 blocks the call and
// shows stderr to the agent. The other preferred tools (docs/agents/tools.md) are not drop-ins, so they are advice.
// Wired in .claude/settings.json; T3 starts the factory's Claude agents with project settings.

const GREP = /(?:^|[;&|(\n]|\$\()\s*(?:sudo\s+)?(?:e|f|z)?grep\s/;

const HEREDOC = /(?<!<)<<-?\s*(["']?)([\w-]+)\1/g;
const RUNS_SHELL = /(?:^|[;&|(])\s*(?:sudo\s+)?(?:\S*\/)?(?:ba|da|z)?sh\b/;

/** The command without its heredoc bodies, which are text for another program. A body that a shell runs stays. */
function withoutHeredocs(command: string): string {
  const kept: string[] = [];
  let ends: string[] = [];
  for (const line of command.split("\n")) {
    if (ends.length > 0) {
      if (line.replace(/^\t+/, "") === ends[0]) ends = ends.slice(1);
      continue;
    }
    kept.push(line);
    if (!RUNS_SHELL.test(line)) ends = [...line.matchAll(HEREDOC)].map((match) => match[2] ?? "");
  }
  return kept.join("\n");
}

/** Why the command should use rg instead, or null when it is fine as it is. */
export function rgHint(command: string): string | null {
  if (!GREP.test(withoutHeredocs(command))) return null;
  return "Use `rg` instead of `grep` (enforced here): same pattern and flags (-n -i -l -c -v -o -w -F; regex is extended by default), no -r needed, and it skips .gitignore'd trees. Pipes work too: `… | rg pattern`. See docs/agents/tools.md.";
}

if (import.meta.main) {
  const input = JSON.parse(await Bun.stdin.text()) as { tool_input?: { command?: string } };
  const hint = rgHint(input.tool_input?.command ?? "");
  if (hint) {
    console.error(hint);
    process.exit(2);
  }
}
