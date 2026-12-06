#!/usr/bin/env bash
# Runs the journey's devices: `start` returns at once and, in the background, installs the emulator, its system image
# and Maestro, then boots <count> emulators from the cached AVD snapshot, so all of it overlaps the JS build. `ready`
# waits for them and prepares each device the way android-emulator-runner did (unlock, animations off). The emulator
# action's run step did the installs in the foreground before every boot (about 55 s).
# The AVD (`test`) is the one the emulator action creates; `-read-only` lets several instances boot from it at once.
# Usage: scripts/ci/emulator.sh start <count> | ready <count>
set -euo pipefail
cmd=$1 count=${2:-1}
sdk=${ANDROID_HOME:?ANDROID_HOME is not set}
adb=$sdk/platform-tools/adb
logs=${RUNNER_TEMP:-/tmp}/journey-devices
ports() { seq 5554 2 $((5554 + 2 * (count - 1))); }

case $cmd in
start)
  mkdir -p "$logs"
  # Maestro installs beside the emulator; `ready` waits for its marker.
  nohup bash -c 'curl -fsSL "https://get.maestro.mobile.dev" | bash && touch "$0/maestro.done"' "$logs" \
    >"$logs/maestro-install.log" 2>&1 &
  # The same packages the emulator action installs (latest, channel 0), so the snapshot it saved loads.
  nohup bash -c '
    set -euo pipefail
    sdkmanager=$(ls "$1"/cmdline-tools/*/bin/sdkmanager | sort -V | tail -1)
    yes | "$sdkmanager" --licenses >/dev/null || true
    "$sdkmanager" --install emulator "system-images;android-34;google_apis;x86_64" --channel=0 >/dev/null
    grep -qx "hw.cpu.ncore=2" ~/.android/avd/test.avd/config.ini || printf "hw.cpu.ncore=2\n" >>~/.android/avd/test.avd/config.ini
    "$1/platform-tools/adb" start-server
    for port in "${@:2}"; do
      nohup "$1/emulator/emulator" -port "$port" -avd test -read-only -no-snapshot-save -no-window \
        -gpu swiftshader_indirect -noaudio -no-boot-anim >"$0/emulator-$port.log" 2>&1 &
    done
    touch "$0/emulators.started"
  ' "$logs" "$sdk" $(ports) >"$logs/emulator-install.log" 2>&1 &
  echo "starting $count emulator(s) and installing Maestro in the background; logs in $logs"
  ;;
ready)
  waitfor() { # <what> <seconds> <test command...>
    local what=$1 limit=$2
    shift 2
    local start=$SECONDS
    until "$@" 2>/dev/null; do
      if ((SECONDS - start > limit)); then
        echo "$what not ready after ${limit}s" >&2
        tail -n 30 "$logs"/*.log >&2 || true
        exit 1
      fi
      sleep 2
    done
    echo "$what ready (waited $((SECONDS - start))s)"
  }
  waitfor "Maestro install" 300 test -e "$logs/maestro.done"
  waitfor "emulator install" 300 test -e "$logs/emulators.started"
  for port in $(ports); do
    serial=emulator-$port
    waitfor "$serial boot" 300 bash -c "[ \"\$('$adb' -s $serial shell getprop sys.boot_completed | tr -d '\r')\" = 1 ]"
    "$adb" -s "$serial" shell input keyevent 82
    for scale in window_animation_scale transition_animation_scale animator_duration_scale; do
      "$adb" -s "$serial" shell settings put global "$scale" 0.0
    done
  done
  ;;
*)
  echo "usage: $0 start <count> | ready <count>" >&2
  exit 2
  ;;
esac
