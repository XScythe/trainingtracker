#!/usr/bin/env bash
# Builds the release JS bundle (Hermes bytecode) without Gradle, running the two commands the React Native Gradle
# plugin's createBundleReleaseJsAndAssets runs (BundleHermesCTask): `expo export:embed`, then `hermesc`. Starting
# Gradle only to run them costs about 90 s. The arguments mirror that task for a Hermes release variant (dev off,
# minify off, hermesc -O -output-source-map), except --reset-cache: Metro's cache keys every transform by the
# file's content and the transformer's config, so a restored cache is safe. A full APK build checks that this
# script's output matches the bundle Gradle packed (see the maestro workflow), so the two cannot drift apart.
# Needs node_modules (bun install). Usage: scripts/ci/js-bundle.sh <out/index.android.bundle>
set -euo pipefail
out=$1
work=$(mktemp -d)
resolve() { node --print "require.resolve('$1', { paths: [require.resolve('$2')] })"; }
entry=$(node -e "require('expo/scripts/resolveAppEntry')" "$PWD" android absolute)
cli=$(resolve @expo/cli expo/package.json)
hermesc="$(dirname "$(resolve hermes-compiler/package.json react-native/package.json)")/hermesc/linux64-bin/hermesc"

node "$cli" export:embed --platform android --dev false --entry-file "$entry" \
  --bundle-output "$work/index.android.bundle" --assets-dest "$work/res" \
  --sourcemap-output "$work/index.android.bundle.packager.map" --minify false
"$hermesc" -w -emit-binary -max-diagnostic-width=80 -out "$work/index.android.bundle.hbc" "$work/index.android.bundle" \
  -O -output-source-map
mkdir -p "$(dirname "$out")"
mv "$work/index.android.bundle.hbc" "$out"
echo "built Hermes bundle $out ($(wc -c <"$out") bytes)"
