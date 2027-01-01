#!/usr/bin/env bash
# Runs one shard's flows on the booted emulator. FLOWS holds one flow path per line.
# Output goes to maestro.log, which the failure summary and the next runs' shard plan read.
# A flow named *-large-text runs at Android's text size 1.3, which Maestro cannot set itself.
set -euo pipefail

mapfile -t flows <<< "$FLOWS"
usual=()
large=()
for flow in "${flows[@]}"; do
  if [[ $flow =~ -large-text\.ya?ml$ ]]; then large+=("$flow"); else usual+=("$flow"); fi
done
# Maestro does not create the report's folder, and fails a passing run without it.
mkdir -p maestro-out
# The report format is what makes a single flow run like several: without it Maestro takes its single-flow path, which
# prints no [Passed]/[Failed] line.
failed=0
# The default 256 KB holds less than one flow. adb waits for a device that is gone without end, hence the time limits.
timeout 20 adb logcat -G 16M || true
: > maestro.log
# run_flows <report name> <flow>...
run_flows() {
  local report=$1
  shift
  maestro test "$@" --format junit --output "maestro-out/$report.xml" --test-output-dir maestro-out 2>&1 | tee -a maestro.log || failed=$?
}
if ((${#usual[@]})); then run_flows report "${usual[@]}"; fi
if ((${#large[@]})); then
  timeout 20 adb shell settings put system font_scale 1.3
  run_flows report-large-text "${large[@]}"
  timeout 20 adb shell settings put system font_scale 1.0
fi
# What Android and the app logged can say why a step failed when the screenshot does not: a keyboard request that was
# ignored, a crash. The emulator is gone once this script ends.
if [[ $failed -ne 0 ]]; then timeout 60 adb logcat -d -v time > maestro-out/logcat.txt || true; fi
# Maestro also keeps the device's log of each flow, a third of what CI uploads. Nobody reads those of a shard that passed.
if [[ $failed -eq 0 ]]; then find maestro-out -name device-logcat.txt -delete; fi
exit "$failed"
