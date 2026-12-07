#!/usr/bin/env bash
# Prints the cache keys the native build reads, as GITHUB_OUTPUT lines. The maestro journey keys its APK and Gradle
# caches with them, and the cache janitor protects the keys main computes now, so both read them from here.
# A cached APK is reused (only its JS replaced) when its key matches, so the key is taken from what Gradle builds from,
# not from a list of config fields: the android/ that expo prebuild generates, the app config expo-constants embeds,
# plugins/ (generated Gradle can apply a file there by path), the native fingerprint and the tracked images and fonts.
# Not covered: a file elsewhere that generated Gradle reads by path at build time, and variables only Gradle reads.
# Needs node_modules (bun install) and a checkout without android/. It runs expo prebuild and leaves android/ (and the
# package.json scripts prebuild rewrites) behind; the journey builds from them.
set -euo pipefail
if [ -e android ]; then
  echo "native-key.sh: android/ already exists; run it on a checkout without one (rm -rf android)" >&2
  exit 1
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# Before prebuild: with an android/ present the fingerprint would hash that too.
fingerprint=$(node node_modules/@expo/fingerprint/bin/cli.js fingerprint:generate --platform android | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).hash')
media=$(git ls-files -s | grep -E '\.(png|jpe?g|webp|gif|ttf|otf)$' | sha256sum | cut -c1-16)
# stdout is the GITHUB_OUTPUT file, so the tools' chatter goes to stderr.
bun x expo prebuild --platform android --no-install >&2
# The script Gradle's release build runs to write assets/app.config, with the same arguments.
node node_modules/expo-constants/scripts/getAppConfig.js "$PWD" "$work" android false production >&2
find android \( -type f -o -type l \) -print0 | LC_ALL=C sort -z | xargs -0 sha256sum >"$work/inputs"
sha256sum <"$work/app.config" >>"$work/inputs"
git ls-files -s -- plugins >>"$work/inputs"
native=$(sha256sum <"$work/inputs" | cut -c1-16)
echo "key=journey-apk-v1-${fingerprint}-${media}-${native}"
echo "gradle=gradle-v3-${fingerprint}"
