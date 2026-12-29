# Project goals

What TrainingTracker is measured by. When two good solutions pull apart, the goal higher on this list wins; when a change would make one of them worse, say so in the PR. `DESIGN.md` says how the app should feel, `CODING_STANDARDS.md` how the code is written.

## The app, most important first

1. **Never lose what was logged.** A Set Log is saved the moment it is recorded, and a Session goes on where it stopped after the app was killed. An update migrates every older database and imports every older Backup.
   - Target: no lost or changed Set Log, ever.
   - Seen by: the migration tests on a populated database, the Backup tests, the tests that resume a Session.
2. **Fast in the gym.** The user is mid-set, with a sweaty thumb and the phone on the floor.
   - Target: a set done as planned is logged with one press, and the rest starts by itself. A set that went differently takes one more step, during the rest.
   - Seen by: `.maestro/session.yaml`. Nothing counts the presses yet.
3. **Advice that is right.** Best-Practice Checks, Progression Suggestions and Goal Profiles say what the evidence says, for this user's Exercises and equipment.
   - Target: every target and threshold has a cited source, and no suggested load is one the Gym Profile cannot make.
   - Seen by: `docs/research/`, the domain's property tests, the weekly mutation testing.
4. **Works alone.** No account, no server, no connection needed at the gym. The user's data leaves the phone only when they export or share it.
5. **Obvious.** Nothing to learn and nothing to configure before the first Session.

Not goals: other users, other platforms, social features.

## The factory

1. **`main` can always be released.** Target: a red `main` is repaired the same day.
2. **Little of the owner's time.** The owner decides what the app should do and looks at pictures; a mistake corrected twice becomes a check (`factory/skills/correct/SKILL.md`).
3. **Short waits.** Target: a PR's checks are done within 15 minutes of its last push, also with ten PRs open.
