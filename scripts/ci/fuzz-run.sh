#!/usr/bin/env bash
# Walks the app at random on the booted emulator for MINUTES (scripts/ci/fuzz-walk.py), and leaves screenshots, the walks'
# steps and the device's logs in fuzz-out. What faults they hold, scripts/ci/fuzz-issue.ts says; this fails only when the
# app was hardly walked.
# The emulator itself can crash (its renderer, after "Failed to find ColorBuffer"), which is not the app's fault: a new one
# goes on with another seed.
# Needs WALK (a number), MINUTES, FONT (Android's font scale) and START (the flow that sets the app up).
set -uo pipefail
out=$PWD/fuzz-out
mkdir -p "$out"
scripts/ci/wait-for-apk.sh || exit 1
pip install --quiet uiautomator2==3.16.0 || exit 1

restart_emulator() {
  pkill -9 -f qemu-system
  sleep 3
  adb kill-server
  rm -f ~/.android/avd/test.avd/*.lock
  "$ANDROID_HOME/emulator/emulator" -port 5554 -avd test -no-snapshot -no-window -gpu swangle_indirect -noaudio \
    -no-boot-anim -no-metrics > "$out/emulator-$round.txt" 2>&1 &
  timeout 60 adb wait-for-device
  timeout 180 bash -c 'until [[ $(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r") == 1 ]]; do sleep 2; done'
  sleep 8
}

# adb waits for a device that is gone without end, hence the time limits.
prepare() {
  timeout 90 adb install -r app.apk
  timeout 20 adb push tests/fixtures/synthetic-lyfta-export.xlsx /sdcard/Download/
  timeout 20 adb shell settings put system font_scale "$FONT"
  # Motion wears the emulator's renderer out.
  for scale in window_animation_scale transition_animation_scale animator_duration_scale; do
    timeout 20 adb shell settings put global "$scale" 0
  done
}

end=$(($(date +%s) + MINUTES * 60))
round=0
while (($(date +%s) < end && round < 8)); do
  round=$((round + 1))
  if ((round > 1)); then restart_emulator; fi
  prepare
  timeout 20 adb logcat -G 16M
  timeout 20 adb logcat -c
  adb logcat -v time > "$out/logcat-$round.txt" &
  logcat=$!
  # A setup that breaks off still leaves an app to walk.
  timeout 240 maestro test --test-output-dir "$out/setup-$round" "$START" || true
  left=$((end - $(date +%s)))
  if ((left > 0)); then
    timeout $((left + 120)) python3 scripts/ci/fuzz-walk.py "$WALK$round" "$(((left + 59) / 60))" "$out" | tee -a "$out/walks.txt"
  fi
  kill "$logcat"
done

steps=$(awk '{ sum += $3 } END { print sum + 0 }' "$out/walks.txt")
if ((steps < 100)); then
  echo "Only $steps steps in $round tries: see the emulator's logs in the artifact" >&2
  exit 1
fi
