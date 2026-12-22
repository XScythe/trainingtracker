# Issue tracker: GitHub

Issues and specs are GitHub issues on `XScythe/trainingtracker` (public), through `gh`, which infers the repo inside a clone. File issues only there, never in `mattpocock/skills`, where many of the skills come from.

## Conventions

- **Read an issue**: `gh issue view <n> --json number,title,body,labels,comments`.
- **Sub-issue**: `gh issue create --parent <parent> …`, or `gh issue edit <parent> --add-sub-issue <child>`.
- **Blocking**: GitHub's native issue dependencies. `gh issue create --blocked-by <n>,<n> …` or `gh issue edit <child> --add-blocked-by <blocker>`. A ticket is unblocked when every blocker is closed.
- **Count open blockers**: `gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by` (0 means startable). `gh issue view <n> --json blockedBy` also lists closed blockers.
- **Close**: post the explanation with `gh issue comment <n> --body "…"`, then `gh issue close <n>`. On an already-closed issue, `gh issue close --comment` drops the comment and still exits 0.
- **"Publish to the issue tracker"** means create an issue. A spec gets the `spec` label, never `ready-for-agent`: the factory's dispatcher starts an implementer on every `ready-for-agent` issue.
- Issues and PRs share one number space: `#42` may be either.

**PRs as a request surface: no.** `/triage` reads this flag: it handles issues only.

## Wayfinding operations

Used by `/wayfinder`. The **map** is one issue labelled `wayfinder:map`, holding the Notes, Decisions-so-far and Fog; its tickets are sub-issues.

- **Child ticket**: a sub-issue of the map, labelled `wayfinder:<type>` (`research`, `prototype`, `grilling` or `task`), assigned to whoever drives it once claimed.
- **Frontier query**: the map's open sub-issues with no assignee and no open blocker, in map order; the first wins. `gh api --paginate repos/{owner}/{repo}/issues/<map>/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0) | "#\(.number) \(.title)"'`
- **Claim**: `gh issue edit <n> --add-assignee @me`, the session's first write.
- **Resolve**: comment the answer, close the issue, then add a pointer (gist and link) to the map's Decisions-so-far.
