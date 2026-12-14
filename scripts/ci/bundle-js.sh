#!/usr/bin/env bash
# Builds the release JS bundle (Hermes bytecode) without Gradle, with the commands and arguments React Native's Gradle
# plugin runs in `:app:createBundleReleaseJsAndAssets`, so the bytes are the ones Gradle would put in the APK. Gradle
# spends most of that task starting and configuring; the bundling itself is a fraction of it.
# Needs node_modules. Usage: scripts/ci/bundle-js.sh <work-dir>; writes <work-dir>/index.android.bundle.
set -euo pipefail
out=$1
mkdir -p "$out/assets"
cli=$(node --print "require.resolve('@expo/cli', { paths: [require.resolve('expo/package.json')] })")
entry=$(node -e "require('expo/scripts/resolveAppEntry')" "$PWD" android absolute)
hermesc=node_modules/hermes-compiler/hermesc/linux64-bin/hermesc

node "$cli" export:embed --platform android --dev false --reset-cache --entry-file "${entry#"$PWD"/}" \
  --bundle-output "$out/index.android.bundle" --assets-dest "$out/assets" \
  --sourcemap-output "$out/index.android.bundle.packager.map" --minify false
"$hermesc" -w -emit-binary -max-diagnostic-width=80 -out "$out/index.android.bundle.hbc" "$out/index.android.bundle" \
  -O -output-source-map
mv "$out/index.android.bundle.hbc" "$out/index.android.bundle"
