#!/usr/bin/env bash
# Measures what open device live streams cost the box (A1761). Usage: run.sh <results folder>.
# Durations: LIVE_MEASURE_WARMUP_S, _IDLE_S, _SALES_S, _SALE_EVERY_S, _SETTLE_S; LIVE_MEASURE_STREAMS.
# LIVE_MEASURE_MODE=checks times only the session checks (LIVE_MEASURE_CHECK_ROUNDS, _CHECK_PAUSE_MS),
# with the server never started.
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: $0 <results folder>" >&2
  exit 2
fi
mkdir -p "$1"
RESULTS="$(cd -P "$1" && pwd)"
SERVER_DIR="$(cd -P "$(dirname "$0")/../.." && pwd)"
REPO="$(cd -P "$SERVER_DIR/../.." && pwd)"
PORT="${LIVE_MEASURE_PORT:-18480}"
export LIVE_MEASURE_PORT="$PORT"
TSX="$SERVER_DIR/node_modules/.bin/tsx"

SCRATCH="$(mktemp -d)"
SCRATCH="$(cd -P "$SCRATCH" && pwd)"
SERVER_PID=""
stop_server() {
  [ -n "$SERVER_PID" ] || return 0
  kill -TERM "$SERVER_PID" 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    kill -0 "$SERVER_PID" 2>/dev/null || break
    sleep 1
  done
  kill -KILL "$SERVER_PID" 2>/dev/null || true
  wait "$SERVER_PID" 2>/dev/null || true
  SERVER_PID=""
}
any_alive() {
  local pid
  for pid in "$@"; do kill -0 "$pid" 2>/dev/null && return 0; done
  return 1
}
TREE=""
collect_tree() {
  local child
  command -v pgrep >/dev/null || return 0
  for child in $(pgrep -P "$1"); do
    TREE="$TREE $child"
    collect_tree "$child"
  done
}
# A signal can end this shell while a foreground step runs, and nothing else stops that step's
# processes; they are listed before any is stopped, as a stopped parent's children lose their link.
cleanup() {
  local pid
  collect_tree $$
  stop_server
  for pid in $TREE; do kill -TERM "$pid" 2>/dev/null || true; done
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    any_alive $TREE || break
    sleep 1
  done
  for pid in $TREE; do kill -KILL "$pid" 2>/dev/null || true; done
  rm -rf "$SCRATCH"
}
trap cleanup EXIT
command -v pgrep >/dev/null || { echo "run.sh needs pgrep" >&2; exit 1; }

if curl -s -o /dev/null "http://127.0.0.1:$PORT/"; then
  echo "port $PORT already answers; choose another with LIVE_MEASURE_PORT" >&2
  exit 1
fi

cd "$SERVER_DIR"
# The seeder and server read many WAITRON_* paths; none inherited from the caller may point outside
# $SCRATCH.
for name in $(compgen -e); do
  case "$name" in WAITRON_*) unset "$name" ;; esac
done
export WAITRON_DEV_ENV_FILE="$SCRATCH/dev.env"
export WAITRON_STATE_DIR="$SCRATCH/state"
export WAITRON_VENUE_DIR="$SCRATCH/state/venue"
export WAITRON_HTTP_PORT="$PORT"
export WAITRON_HTTP_LANDING_PORT=0
export WAITRON_STAFF_PORT=$((PORT + 1))
export WAITRON_SPARE_STORE_PORT=$((PORT + 2))
export WAITRON_SPARE_STORE_LOOPBACK_PORT=$((PORT + 3))

echo "== seeding a demo venue in $SCRATCH"
"$TSX" scripts/dev-setup.ts >"$SCRATCH/seed.log" 2>&1 || { cat "$SCRATCH/seed.log"; exit 1; }
echo "== enrolling devices"
"$TSX" scripts/a1761/live-measure.ts enrol "$WAITRON_DEV_ENV_FILE" "$SCRATCH/cookies.json"

if [ "${LIVE_MEASURE_MODE:-}" = "checks" ]; then
  echo "== timing session checks"
  "$TSX" scripts/a1761/live-measure.ts checks "$WAITRON_DEV_ENV_FILE" "$SCRATCH/cookies.json" "$RESULTS"
  exit 0
fi

node scripts/copy-migrations.mjs >/dev/null
export WAITRON_MIGRATIONS_DIR="$SERVER_DIR/dist/drizzle"
WAITRON_DEV_HOUR_RELEASE="$(cd "$REPO" && node --input-type=module -e \
  'import { readBuildHourRelease } from "./scripts/generate-hour-release.mjs"; console.log(JSON.stringify(readBuildHourRelease({ cwd: process.cwd() })))')"
export WAITRON_DEV_HOUR_RELEASE
export LIVE_MEASURE_PROBE_FILE="$SCRATCH/probe.jsonl"

echo "== starting the server"
node --import tsx --import ./scripts/dev-hour-release.mjs --import ./scripts/a1761/live-measure-probe.mjs \
  --env-file="$WAITRON_DEV_ENV_FILE" \
  --env-file-if-exists="$WAITRON_STATE_DIR/secrets.env" \
  --env-file-if-exists="$WAITRON_STATE_DIR/trading.env" \
  src/bin.ts >"$SCRATCH/server.log" 2>&1 &
SERVER_PID=$!
echo "server pid $SERVER_PID"
for _ in $(seq 1 120); do
  curl -s -o /dev/null "http://127.0.0.1:$PORT/api/till" && break
  kill -0 "$SERVER_PID" 2>/dev/null || { tail -50 "$SCRATCH/server.log"; exit 1; }
  sleep 1
done

echo "== measuring"
DRIVER_STATUS=0
"$TSX" scripts/a1761/live-measure.ts run "$SCRATCH/cookies.json" "$LIVE_MEASURE_PROBE_FILE" "$RESULTS" ||
  DRIVER_STATUS=$?

stop_server
cp "$LIVE_MEASURE_PROBE_FILE" "$SCRATCH/server.log" "$RESULTS/" || true
exit "$DRIVER_STATUS"
