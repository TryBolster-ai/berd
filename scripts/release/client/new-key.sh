#!/usr/bin/env bash
# Makes the key that releases of HQ's screens are signed with, once, by the person who
# owns the repository. After it, each release is offered to installed apps.
#
#   just hq-update-key
#
# The secret half goes into GitHub's secrets, where the release uses it and nobody can read
# it, and is kept nowhere else. The public half goes into the app, so commit it.
#
# An app only knows the key it was built with. A new key therefore cuts off every app that
# is installed until it gets a new installer, and this refuses to make a second one unless
# it is told to with --replace.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../.."

repo="TryBolster-ai/berd"
public="src-tauri/hq-update-key.pub"

if [[ -s "$public" && "${1:-}" != "--replace" ]]; then
  echo "There is a key already. Apps that are installed only take updates signed with it." >&2
  echo "To replace it anyway: just hq-update-key --replace" >&2
  exit 1
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# No password: it would have to be kept in the same place as the key.
node_modules/.bin/tauri signer generate --ci -w "$work/key" >/dev/null
gh secret set HQ_UPDATE_KEY --repo "$repo" <"$work/key"
# Last, so that an app never gets a key that no release is signed with.
cp "$work/key.pub" "$public"
echo "Done. Commit $public and release it, then build a new app."
