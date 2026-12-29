#!/usr/bin/env bash
# Fetches the APK some run already built for a native key (scripts/ci/native-key.sh), and says as a GITHUB_OUTPUT line
# whether there was one: `found=true` or `found=false`.
# The store is the artifacts of this repository's runs, named by the key. A cache would not do: GitHub keeps what a PR
# caches from every other PR, so each PR of a stack built the same APK again.
# Usage: scripts/ci/native-apk.sh <key> <out.apk>    Needs GH_TOKEN with actions: read.
set -euo pipefail
key=$1 out=$2
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# Anyone can open a PR from a fork and upload an artifact under any name, so only this repository's own branches count.
runs=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$key&per_page=100" \
  --jq '.artifacts[] | select((.expired | not) and .workflow_run.head_repository_id == .workflow_run.repository_id) | .workflow_run.id')
for run in $runs; do
  rm -rf "$work/apk" && mkdir "$work/apk"
  # An artifact can expire or be deleted between the two calls: the next one is as good.
  if gh run download "$run" --name "$key" --dir "$work/apk" >&2; then
    mkdir -p "$(dirname "$out")"
    mv "$work/apk/app-release.apk" "$out"
    echo "native APK $key: built by run $run" >&2
    echo "found=true"
    exit 0
  fi
done
echo "native APK $key: no run has built it" >&2
echo "found=false"
