#!/usr/bin/env bash
# Temporarily run an app against the LOCAL @ontoverse/* packages (built from
# packages/*) instead of the versions from npm.
#
#   scripts/use-local-packages.sh [app]            build + pack + install into the app
#   scripts/use-local-packages.sh [app] --restore  put the npm versions back
#
# [app] defaults to ontoverse-demo-app. The app's package.json and yarn.lock are
# NOT modified: the packed tarballs are unpacked straight into
# apps/<app>/node_modules/@ontoverse/, so `git status` stays clean and re-running
# after every code change always picks up the new build (no yarn cache involved).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP="ontoverse-demo-app"
RESTORE=0
for a in "$@"; do
  case "$a" in
    --restore) RESTORE=1 ;;
    *) APP="$a" ;;
  esac
done

APP_DIR="$ROOT/apps/$APP"
TARGET="$APP_DIR/node_modules/@ontoverse"
[[ -d "$APP_DIR" ]] || { echo "No such app: $APP_DIR" >&2; exit 1; }
[[ -d "$APP_DIR/node_modules" ]] || { echo "Run 'yarn --cwd apps/$APP install' first." >&2; exit 1; }

if [[ $RESTORE -eq 1 ]]; then
  rm -rf "$TARGET" "$APP_DIR/node_modules/.yarn-integrity" "$APP_DIR/.next"
  yarn --cwd "$APP_DIR" install --frozen-lockfile
  echo "Restored npm @ontoverse/* packages in $APP."
  exit 0
fi

# package dir -> installed name, only the ones this app actually depends on.
declare -a PKGS=()
for pair in "ontoverse:core" "ui:ui" "server:server"; do
  dir="${pair%%:*}"; name="${pair##*:}"
  if grep -q "\"@ontoverse/$name\"" "$APP_DIR/package.json"; then PKGS+=("$dir:$name"); fi
done
[[ ${#PKGS[@]} -gt 0 ]] || { echo "$APP depends on no @ontoverse/* packages." >&2; exit 1; }

echo "==> Building packages"
yarn --cwd "$ROOT" build:packages

mkdir -p "$ROOT/tarballs"
for pair in "${PKGS[@]}"; do
  dir="${pair%%:*}"; name="${pair##*:}"
  echo "==> Packing @ontoverse/$name"
  # npm pack prints the tarball filename on its last line.
  tgz="$(cd "$ROOT/packages/$dir" && npm pack --silent --pack-destination "$ROOT/tarballs" | tail -n1)"
  dest="$TARGET/$name"
  rm -rf "$dest"; mkdir -p "$dest"
  tar -xzf "$ROOT/tarballs/$tgz" -C "$dest" --strip-components=1
  echo "    installed $tgz -> ${dest#$ROOT/}"
done

# Drop the bundler cache so transpiled copies of the old packages aren't reused.
# (Best effort: a running dev server may be writing into .next. Stop it and re-run
# if the app keeps showing old code.)
rm -rf "$APP_DIR/.next" 2>/dev/null || echo "Note: could not clear $APP_DIR/.next (dev server running?); restart the dev server."
echo "Done. Start the app with: yarn --cwd apps/$APP dev   (undo: scripts/use-local-packages.sh $APP --restore)"
