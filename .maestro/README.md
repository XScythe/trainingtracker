# Maestro flows

End-to-end journeys for the Android app. Every `*.yaml` here is a flow; later tickets add more.

## Run against a connected phone

1. Install Maestro: `curl -fsSL "https://get.maestro.mobile.dev" | bash`
2. Connect the phone with USB debugging and check `adb devices` lists it.
3. Install a build with `adb install -r trainingtracker.apk` (the APK attached to a tagged GitHub Release), or build and install natively with `bunx expo run:android --device`. `bun run android` only starts the dev server and does not install the package.
4. From the repo root: `maestro test .maestro` (one flow: `maestro test .maestro/home.yaml`).

Screenshots land in the working directory; CI uploads them as an artifact.
