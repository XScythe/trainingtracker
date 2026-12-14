#!/usr/bin/env bash
# Runs one shard's flows on the booted emulator. FLOWS holds one flow path per line.
# Output goes to maestro.log, which the failure summary and the next runs' shard plan read.
set -euo pipefail

mapfile -t flows <<< "$FLOWS"
# Maestro does not create the report's folder, and fails a passing run without it.
mkdir -p maestro-out
# The report format is what makes a single flow run like several: without it Maestro takes its single-flow path, which
# prints no [Passed]/[Failed] line.
maestro test "${flows[@]}" --format junit --output maestro-out/report.xml --test-output-dir maestro-out 2>&1 | tee maestro.log
