#!/usr/bin/env bash
# Prints, as Markdown, the last warnings and errors a device log holds about the app: React Native's, the keyboard's and
# the crash reporter's. The rest of an emulator's log is noise.
# Usage: scripts/ci/app-warnings.sh <file>   (what `adb logcat -v time` printed)
set -euo pipefail

file=$1
if [[ ! -s $file ]]; then
  echo "No device log was saved."
  exit 0
fi
# A line reads "12-21 14:13:50.123 W/InputMethodManager( 4242): text". A line logged again is printed once.
lines=$(awk '
  $3 !~ /^[WEF]\// { next }
  $3 ~ /^.\/(ReactNative|unknown:|AndroidRuntime|InputMethodManager|Expo|SQLite)/ || /app\.trainingtracker/ {
    sub(/\( *[0-9]+\)/, "")
    if (!seen[substr($0, 20)]++) print
  }' "$file" | tail -n 25)
if [[ -z $lines ]]; then
  echo "The device log holds no warning about the app. All of it: \`$file\` in the artifact."
  exit 0
fi
printf 'What the device logged about the app, newest last. All of it: `%s` in the artifact.\n\n```text\n%s\n```\n' "$file" "$lines"
