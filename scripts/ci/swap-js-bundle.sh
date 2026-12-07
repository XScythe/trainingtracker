#!/usr/bin/env bash
# Replaces the JS bundle inside a cached release APK with a freshly built one, then re-aligns and re-signs it.
# Only valid when nothing else in the APK would change: the workflow's cache key (scripts/ci/native-key.sh, which says
# what it covers) guarantees that.
# Usage: scripts/ci/swap-js-bundle.sh <cached.apk> <index.android.bundle> <out.apk>
set -euo pipefail
cached=$1 bundle=$2 out=$3
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
work=$(mktemp -d)
cp "$cached" "$work/app.apk"
mkdir -p "$work/assets"
cp "$bundle" "$work/assets/index.android.bundle"
# Old signatures would not match the new contents; apksigner writes fresh ones.
zip -q -d "$work/app.apk" 'META-INF/*' || true
(cd "$work" && zip -q -0 app.apk assets/index.android.bundle)
"$tools/zipalign" -p -f 4 "$work/app.apk" "$work/aligned.apk"
"$tools/apksigner" sign --ks android/app/debug.keystore --ks-pass pass:android \
  --ks-key-alias androiddebugkey --key-pass pass:android --out "$out" "$work/aligned.apk"
unzip -p "$out" assets/index.android.bundle | cmp - "$bundle"
echo "swapped JS bundle into $out"
