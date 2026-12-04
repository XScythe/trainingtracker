#!/usr/bin/env bash
# Installs the pinned guard binaries (gitleaks, actionlint, zizmor) once per clone, into <git common dir>/tools/bin,
# so every linked worktree shares them and no ignored file lands in a worktree (the pruner keeps worktrees that have any).
# Outside a git checkout it falls back to ./.tools/bin.
# Works on the VPS and in CI (linux x86_64/arm64). Safe to re-run.
set -euo pipefail

GITLEAKS_VERSION=8.30.0
ACTIONLINT_VERSION=1.7.7
ZIZMOR_VERSION=1.33.1

root="$(cd "$(dirname "$0")/.." && pwd)"
if common="$(git -C "$root" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)"; then
  bin="$common/tools/bin"
else
  bin="$root/.tools/bin"
fi
mkdir -p "$bin"

case "$(uname -m)" in
  x86_64) gl_arch=x64; al_arch=amd64; zz_arch=x86_64 ;;
  aarch64|arm64) gl_arch=arm64; al_arch=arm64; zz_arch=aarch64 ;;
  *) echo "unsupported arch $(uname -m)" >&2; exit 1 ;;
esac

installed() { [ -x "$bin/$1" ] && "$bin/$1" --version 2>&1 | grep -q "$2"; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

installed gitleaks "$GITLEAKS_VERSION" || {
  curl -fsSL "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_${gl_arch}.tar.gz" | tar -xz -C "$tmp" gitleaks
  install "$tmp/gitleaks" "$bin/gitleaks"
}
installed actionlint "$ACTIONLINT_VERSION" || {
  curl -fsSL "https://github.com/rhysd/actionlint/releases/download/v${ACTIONLINT_VERSION}/actionlint_${ACTIONLINT_VERSION}_linux_${al_arch}.tar.gz" | tar -xz -C "$tmp" actionlint
  install "$tmp/actionlint" "$bin/actionlint"
}
installed zizmor "$ZIZMOR_VERSION" || {
  curl -fsSL "https://github.com/zizmorcore/zizmor/releases/download/v${ZIZMOR_VERSION}/zizmor-${zz_arch}-unknown-linux-gnu.tar.gz" | tar -xz -C "$tmp"
  install "$(find "$tmp" -name zizmor -type f | head -1)" "$bin/zizmor"
}
echo "tools ok in $bin"
