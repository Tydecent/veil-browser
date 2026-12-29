#!/usr/bin/env bash
set -euo pipefail

if ! electron_bin="$(command -v "${VEIL_TEST_ELECTRON:-electron}")"; then
  echo 'Electron executable not found. Set VEIL_TEST_ELECTRON to its path.' >&2
  exit 1
fi
electron_dir="$(dirname "$(readlink -f "$electron_bin")")"
if [[ -f "$electron_dir/resources/app.asar" || -d "$electron_dir/resources/app" ]]; then
  echo 'Use the standalone Electron distribution to run the source smoke test.' >&2
  exit 1
fi

unset ELECTRON_RUN_AS_NODE
if [[ -z "${VEIL_TEST_ELECTRON:-}" ]]; then
  install-electron
fi

profile="$(mktemp -d)"
trap 'rm -rf -- "$profile"' EXIT
export VEIL_USER_DATA="$profile"
timeout --kill-after=5s 45s "$electron_bin" "$@" tests/electron/smoke.js
