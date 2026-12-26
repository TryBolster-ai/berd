#!/usr/bin/env bash
# Shows Bolster HQ as it is in this folder, at http://127.0.0.1:1540, so that a change can
# be tried before anybody else gets it. "Show it" in HQ starts this (see .bolster/try.json),
# and after that HQ starts it by itself when a change to HQ is opened, until somebody stops it.
# It also works by hand: bash scripts/try-in-hq.sh, and Ctrl-C to end it.
#
# - When only the screens changed, they work with the real HQ, because that is where a
#   person's own chats and products are. What they do there is real.
# - When the server changed too, the real one does not have the change yet. Then a server of
#   this folder runs as well, with a company of its own that starts out empty. It is given
#   none of the keys and addresses this computer knows, so it cannot reach anything real.
#
# It shows HQ as in a browser, also beside the conversation in HQ itself. What only the
# desktop app has, such as coding on this computer, cannot be tried this way.
#
# It must run on macOS's own bash, which is 3.2.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Not those of `pnpm dev` and `pnpm hq:server` (1520 and 4152), which can run meanwhile.
SCREENS_PORT=1540
SERVER_PORT=4160
OFFICE_PORT=4161
REAL_HQ=https://hq.bolsterbuilt.com

started_by=$PPID
children=()

is_alive() { kill -0 "$1" 2>/dev/null; }

# Nothing is printed before everything has ended: when the app that started this crashed,
# nobody reads any more, and printing would end this script instead.
end_everything() {
  trap - EXIT
  trap '' HUP INT TERM
  [[ ${#children[@]} -gt 0 ]] || return 0
  kill "${children[@]}" 2>/dev/null || true
  for _ in {1..30}; do
    local left=0 child
    for child in "${children[@]}"; do
      if is_alive "$child"; then left=1; fi
    done
    [[ $left == 1 ]] || return 0
    sleep 0.1
  done
  kill -9 "${children[@]}" 2>/dev/null || true
}
trap end_everything EXIT
trap 'exit 0' HUP INT TERM

is_taken() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

needs_port() {
  if is_taken "$1"; then
    echo "Another program on this computer already uses port $1. Close it and try again." >&2
    exit 1
  fi
}

# Compared with where this work started, or else what others changed on main since then would
# count. Managed HQ workspaces have no .git folder and keep their starting tree in ../base.
# When neither can be told, a server of its own is the one that does no harm.
has_server_changes() {
  if [[ -f ../meta.json && -d ../base ]]; then
    if [[ ! -d ../base/server && ! -d server ]]; then
      return 1
    fi
    if [[ ! -d ../base/server || ! -d server ]]; then
      return 0
    fi
    if diff -rq -x tests -x node_modules -x .DS_Store ../base/server server >/dev/null 2>&1; then
      return 1
    fi
    return 0
  fi
  local start
  start="$(git merge-base origin/main HEAD 2>/dev/null)" || return 0
  ! git diff --quiet "$start" -- server ':!server/tests' ||
    [[ -n "$(git ls-files --others --exclude-standard -- server ':!server/tests')" ]]
}

prepare() {
  export PATH="$PWD/bin:$PATH"
  if ! cmp -s pnpm-lock.yaml node_modules/.pnpm/lock.yaml; then
    echo "Getting what HQ is built from. The first time this takes a few minutes."
    pnpm install --frozen-lockfile --config.confirmModulesPurge=false
  fi
  if [[ ! -f sdk/dist/index.js ]] ||
    [[ -n "$(find sdk/src sdk/tsconfig.json -newer sdk/dist/index.js | head -n 1)" ]]; then
    pnpm --filter @aaif/goose-sdk build:ts
  fi
  # They are not in this public repository, and not everybody has them.
  if ! pnpm --silent brand:assets 2>/dev/null; then
    echo "Bolster's font and icons are not on this computer. Others are shown instead."
  fi
}

start_server() {
  mkdir -p .bolster-hq-data/try-in-hq
  # Nothing else of the environment: with the DATABASE_URL or a key of the real HQ in it, a
  # change that is only being tried would write there.
  env -i PATH="$PATH" HOME="$HOME" TMPDIR="${TMPDIR:-/tmp}" \
    BOLSTER_HQ_HOST=127.0.0.1 \
    BOLSTER_HQ_PORT="$SERVER_PORT" \
    BOLSTER_HQ_OFFICE_PORT="$OFFICE_PORT" \
    BOLSTER_HQ_DATA_DIR="$PWD/.bolster-hq-data/try-in-hq" \
    node server/hq-server.mjs &
  children+=("$!")
}

# VITE_HQ_TRIED: Google does not sign anybody in inside an app, so these screens send the
# person to their own browser for it and wait.
start_screens() {
  VITE_HQ_TRIED=1 VITE_HQ_SERVER="$1" VITE_PORT="$SCREENS_PORT" \
    node node_modules/vite/bin/vite.js --host 127.0.0.1 --strictPort &
  children+=("$!")
}

# Until one of them ends, or whoever started this is gone without having ended it.
stay() {
  local child
  while is_alive "$started_by"; do
    for child in "${children[@]}"; do
      is_alive "$child" || return 1
    done
    sleep 1
  done
}

needs_port "$SCREENS_PORT"
if has_server_changes; then
  needs_port "$SERVER_PORT"
  needs_port "$OFFICE_PORT"
  prepare
  echo "This change also touches HQ's server. So this is an HQ of its own on this computer, and it starts out empty."
  start_server
  # HQ counts as started once its screens answer, and without the server they say that
  # Bolster HQ cannot be reached.
  while ! is_taken "$SERVER_PORT" && is_alive "${children[0]}" && is_alive "$started_by"; do
    sleep 0.2
  done
  start_screens "http://127.0.0.1:$SERVER_PORT"
else
  prepare
  echo "These are the screens of this folder with the real HQ. What you do here is real."
  start_screens "$REAL_HQ"
fi
stay
