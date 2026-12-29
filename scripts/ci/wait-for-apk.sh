#!/usr/bin/env bash
# Downloads this run's app-apk artifact into the current folder, waiting for the job that uploads it: a shard boots its
# emulator while the APK is made (.github/workflows/apk.yml). `apk / build` uploads it, or `apk / native` after it when the
# native part has to be built. The second ends last, skipped when it had nothing to do, so with it ended and still no APK
# this gives up.
# Needs GH_TOKEN with actions: read.
set -euo pipefail

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# A failed try can leave half a file behind, which the next one would refuse to overwrite.
download() {
  rm -rf "$work/apk" && mkdir "$work/apk"
  gh run download "$GITHUB_RUN_ID" --name app-apk --dir "$work/apk" 2>"$work/error" && mv "$work/apk/app.apk" app.apk
}

until download; do
  # Empty while the job runs; a failed request is asked again.
  conclusion=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs?filter=latest" \
    --jq '.jobs[] | select(.name == "apk / native") | .conclusion // ""') || conclusion=
  if [[ -n $conclusion ]]; then
    # It may have uploaded the APK just after the try above.
    download && break
    echo "no APK: the native job ended in $conclusion (see the build job too)" >&2
    cat "$work/error" >&2 2>/dev/null || true
    exit 1
  fi
  sleep "${APK_POLL_SECONDS:-5}"
done
