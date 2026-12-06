#!/usr/bin/env bash
# Prints the cache keys the native build reads, as GITHUB_OUTPUT lines. The maestro journey keys its APK, Gradle and Metro
# caches with them, and the cache janitor protects the keys main computes now, so both read them from here.
# Needs node_modules (bun install) in the current checkout.
set -euo pipefail
fingerprint=$(node node_modules/@expo/fingerprint/bin/cli.js fingerprint:generate --platform android | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).hash')
media=$(git ls-files -s | grep -E '\.(png|jpe?g|webp|gif|ttf|otf)$' | sha256sum | cut -c1-16)
echo "key=journey-apk-v1-${fingerprint}-${media}"
echo "gradle=gradle-v3-${fingerprint}"
# Metro's transforms depend on the installed packages and the bundler config; app sources are keyed inside the cache.
echo "metro=metro-v1-$(cat bun.lock metro.config.js babel.config.js tailwind.config.js | sha256sum | cut -c1-16)"
