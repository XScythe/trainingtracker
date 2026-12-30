# Shell tools

Installed on the agent host (`~/.local/bin`).

- `rg` in place of `grep`, **enforced** by a hook (`.claude/hooks/shell-tools.ts`), in pipes too: `git log | rg fix`. `rg --files -g '*.ts'` lists files.
- `fd` finds files by name: `fd sessions src`, `fd -e ts -t f`. It skips hidden and ignored files without `-H` / `-I`.
- `ast-grep` searches and rewrites code by shape: `ast-grep -p 'console.log($$$)' -r '' -U -l tsx`. Good for finding every instance of a review finding's class.
- `dust -d 2 <dir>` sizes folders, much faster than `du` over many worktrees.
- `hyperfine 'bun run typecheck'` times a command. The host's CPU speed varies a lot, so compare the fastest runs, not the averages.

In Claude Code each command starts in the project folder, whatever the one before it did (`.claude/settings.json`), so relative paths always start there. To work elsewhere, begin the command with `cd <dir> &&`.
