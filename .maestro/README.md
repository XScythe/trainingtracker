# Maestro flows

End-to-end journeys for the Android app. Every `*.yaml` or `*.yml` file directly here is a flow (except Maestro's `config.yaml`/`config.yml`); later tickets add more.

Every flow begins with `- runFlow: subflows/start.yaml`, which clears app data, waits for the app (launching again, up to twice, if no first screen appears), and passes the first-run screens to the Train tab. A ticket that adds a first-run screen changes that file, and `keyboard-footer.yaml`, which only runs `subflows/launch.yaml` and types through the first-run screens itself. Tap list rows by `testID` (`id:`), not by text that a search field or heading may also show. Wait with `extendedWaitUntil` rather than assuming a screen is already there. The CI emulator is small (320×640 dp), so `scrollUntilVisible` anything below the Goal Profiles on Settings before looking for it.

`src/tooling/flow-labels.test.ts` fails when a flow looks for words that nothing in the app says any more. It does not know which screen shows them, or when, so a flow can pass it and still fail on the emulator.

CI (`.github/workflows/maestro.yml`) reuses the APK any run, of any PR, built for the same native key (`scripts/ci/native-key.sh`, `scripts/ci/native-apk.sh`), and only rebuilds the JS bundle (`scripts/ci/bundle-js.sh`, without Gradle) and swaps it in (`scripts/ci/swap-js-bundle.sh`); a change to native dependencies, `app.json` or bundled images builds the full APK once, while other runs that need the same one wait for it, and checks that the script still makes Gradle's bundle byte for byte.

CI splits the flows across emulator jobs that run at once (`scripts/ci/maestro-shards.ts`). Each flow costs what it took in the last runs, and a new flow is estimated from its command count, so a flow needs no list or setting: add the file and the next run places it. A shard is added while it ends the run sooner, up to six; the longest flow is the floor, so splitting a long flow is what shortens a run past that. The shards boot their emulators while the APK is built and each takes it when it is uploaded (`scripts/ci/wait-for-apk.sh`). Flows must not depend on one another: each starts from cleared app data, and which flows share an emulator changes from run to run.

A flow named `*-large-text.yaml` runs at Android's text size 1.3, which Maestro cannot set: `scripts/ci/maestro-run.sh` sets it over `adb` and runs such a shard's flows after the others. On a phone, run `adb shell settings put system font_scale 1.3` first, and `1.0` after.

## Run against a connected phone

1. Install Maestro: `curl -fsSL "https://get.maestro.mobile.dev" | bash`
2. Connect the phone with USB debugging and check `adb devices` lists it.
3. Install a build with `adb install -r trainingtracker.apk` (the APK attached to a tagged GitHub Release), or build and install natively with `bunx expo run:android --device`. `bun run android` only starts the dev server and does not install the package.
4. `lyfta-import.yaml` picks a file from the phone's Downloads, so put the synthetic export there: `adb push tests/fixtures/synthetic-lyfta-export.xlsx /sdcard/Download/`.
5. From the repo root: `maestro test .maestro` (one flow: `maestro test .maestro/home.yaml`).

Screenshots land in the working directory; CI stores them with 256 colours (`scripts/ci/shrink-shots.ts`: photos show slight bands) and uploads them as one `maestro-screenshots-<shard>` artifact per shard. `bun run shots <pr>` fetches those of a PR, says which flows passed and writes them as one page; names after the PR pick screenshots.
