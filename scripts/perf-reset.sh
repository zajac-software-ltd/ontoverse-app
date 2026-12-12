#!/usr/bin/env bash
# Reset synthetic perf data: clear previously generated records, then regenerate.
# Usage: scripts/perf-reset.sh [generator options]   e.g. scripts/perf-reset.sh --items 50000 --skew 1
# Only nodes with `synthetic: true` are deleted; other data is untouched.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT/apps/ontoverse-demo-app/.env.local}"

# Load env in a subshell-safe way (only affects this script).
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

echo "Target: ${DB_SCHEME:-neo4j}://${DB_HOST:-localhost}:${DB_PORT:-7687} / db=${DB_DATABASE:-(default)}"

# Default to 50000 items unless the caller passes --items.
ARGS=("$@")
if [[ " ${ARGS[*]-} " != *" --items "* ]]; then ARGS+=(--items 50000); fi

node "$ROOT/scripts/generate-perf-data.mjs" --clear --yes
node "$ROOT/scripts/generate-perf-data.mjs" "${ARGS[@]}" --yes
