#!/usr/bin/env bash
# Prints the cache keys the native build reads, as GITHUB_OUTPUT lines. The maestro journey keys its APK and Gradle
# caches with them, and the cache janitor protects the keys main computes now, so both read them from here.
# Needs node_modules (bun install) in the current checkout.
set -euo pipefail
fingerprint=$(node node_modules/@expo/fingerprint/bin/cli.js fingerprint:generate --platform android | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).hash')
media=$(git ls-files -s | grep -E '\.(png|jpe?g|webp|gif|ttf|otf)$' | sha256sum | cut -c1-16)
echo "key=journey-apk-v1-${fingerprint}-${media}"
echo "gradle=gradle-v2-${fingerprint}"
