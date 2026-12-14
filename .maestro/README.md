# Maestro flows

End-to-end journeys for the Android app. Every `*.yaml` here is a flow; later tickets add more.

Every flow begins with `- runFlow: subflows/start.yaml`, which clears app data, waits for the app (launching again, up to twice, if no first screen appears), and passes the first-run screens to Home. A ticket that adds a first-run screen changes that file, and `keyboard-footer.yaml`, which only runs `subflows/launch.yaml` and types through the first-run screens itself. Tap list rows by `testID` (`id:`), not by text that a search field or heading may also show. Wait with `extendedWaitUntil` rather than assuming a screen is already there. The CI emulator is small (320×640 dp), so `scrollUntilVisible` a row of Home's menu before tapping it.

CI (`.github/workflows/maestro.yml`) reuses the last APK built for the same native fingerprint and image/font set, and only rebuilds and swaps in the JS bundle (`scripts/ci/swap-js-bundle.sh`); a change to native dependencies, `app.json` or bundled images builds the full APK.

## Run against a connected phone

1. Install Maestro: `curl -fsSL "https://get.maestro.mobile.dev" | bash`
2. Connect the phone with USB debugging and check `adb devices` lists it.
3. Install a build with `adb install -r trainingtracker.apk` (the APK attached to a tagged GitHub Release), or build and install natively with `bunx expo run:android --device`. `bun run android` only starts the dev server and does not install the package.
4. `lyfta-import.yaml` picks a file from the phone's Downloads, so put the synthetic export there: `adb push tests/fixtures/synthetic-lyfta-export.xlsx /sdcard/Download/`.
5. From the repo root: `maestro test .maestro` (one flow: `maestro test .maestro/home.yaml`).

Screenshots land in the working directory; CI uploads them as an artifact.
