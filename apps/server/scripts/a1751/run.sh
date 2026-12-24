#!/usr/bin/env bash
# Measures whether a flood of customer-menu requests slows the till (A1751). Usage: run.sh <results folder>.
# Ports start at FLOOD_MEASURE_PORT (default 18680) and use the next three. Windows: quiet, flood, quiet,
# flood, each FLOOD_MEASURE_WINDOW_S (300) after FLOOD_MEASURE_WARMUP_S (60) of the till alone, with
# FLOOD_MEASURE_CLIENTS (64) flooding. FLOOD_MEASURE_MODE=control floods the trading port's original
# photos instead, in one quiet and one flood window, to show the measurement can see a slowdown.
# FLOOD_MEASURE_MODE=guest adds availability reads and basket checks on the disposable table host,
# and unpaid collection orders, which it counts in the database at the end. Its last pair, quiet-3 and
# burst, is 125 seconds each whatever FLOOD_MEASURE_WINDOW_S says: 480 orders are sent evenly over a
# minute and then 480 checks, on a host that allows 600; FLOOD_MEASURE_BURST=off leaves the pair out.
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: $0 <results folder>" >&2
  exit 2
fi
mkdir -p "$1"
RESULTS="$(cd -P "$1" && pwd)"
if [ -e "$RESULTS/quiet-1.json" ]; then
  echo "$RESULTS already holds an earlier run's results; choose another folder" >&2
  exit 2
fi
SERVER_DIR="$(cd -P "$(dirname "$0")/../.." && pwd)"
REPO="$(cd -P "$SERVER_DIR/../.." && pwd)"
PORT="${FLOOD_MEASURE_PORT:-18680}"
export FLOOD_MEASURE_PORT="$PORT"
TSX="$SERVER_DIR/node_modules/.bin/tsx"
HOSTNAME_ON_CERT="menu.flood-measure.test"

SCRATCH="$(mktemp -d)"
SCRATCH="$(cd -P "$SCRATCH" && pwd)"
SERVER_PID=""
STAND_IN_PID=""
stop_pid() {
  local pid="$1"
  [ -n "$pid" ] || return 0
  kill -TERM "$pid" 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
  kill -KILL "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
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
  stop_pid "$SERVER_PID"
  SERVER_PID=""
  stop_pid "$STAND_IN_PID"
  STAND_IN_PID=""
  for pid in $TREE; do kill -TERM "$pid" 2>/dev/null || true; done
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    any_alive $TREE || break
    sleep 1
  done
  for pid in $TREE; do kill -KILL "$pid" 2>/dev/null || true; done
  rm -rf "$SCRATCH"
}
trap cleanup EXIT

for tool in lsof pgrep; do
  command -v "$tool" >/dev/null || { echo "run.sh needs $tool" >&2; exit 1; }
done
for port in "$PORT" $((PORT + 1)) $((PORT + 2)) $((PORT + 3)); do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "port $port is in use; choose another base with FLOOD_MEASURE_PORT" >&2
    exit 1
  fi
done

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
CUSTOMER_SOCKET="$SCRATCH/customer.sock"

echo "== building the customer menu app"
(cd "$REPO" && pnpm --filter @waitron/customer-menu build) >"$SCRATCH/build.log" 2>&1 ||
  { cat "$SCRATCH/build.log"; exit 1; }
CUSTOMER_APP="$REPO/apps/customer-menu/dist"
/usr/bin/grep -q '<script type="application/json" id="customer-menu-data">' "$CUSTOMER_APP/index.html" ||
  { echo "the built customer menu page has no snapshot slot" >&2; exit 1; }

echo "== seeding a demo venue in $SCRATCH"
"$TSX" scripts/dev-setup.ts >"$SCRATCH/seed.log" 2>&1 || { cat "$SCRATCH/seed.log"; exit 1; }

echo "== starting the Cloud stand-in"
"$TSX" scripts/a1751/cloud-stand-in.ts "$WAITRON_STATE_DIR" "$HOSTNAME_ON_CERT" "$SCRATCH/stand-in.json" \
  >"$SCRATCH/stand-in.log" 2>&1 &
STAND_IN_PID=$!
for _ in $(seq 1 60); do
  [ -s "$SCRATCH/stand-in.json" ] && break
  kill -0 "$STAND_IN_PID" 2>/dev/null || { cat "$SCRATCH/stand-in.log"; exit 1; }
  sleep 1
done
[ -s "$SCRATCH/stand-in.json" ] || { echo "the Cloud stand-in never became ready" >&2; exit 1; }
CLOUD_ORIGIN="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).origin)' "$SCRATCH/stand-in.json")"

echo "== seeding the online menu, the certificate and the seller"
"$TSX" scripts/a1751/flood-measure.ts seed "$WAITRON_DEV_ENV_FILE" "$WAITRON_STATE_DIR" "$SCRATCH/stand-in.json" \
  "$HOSTNAME_ON_CERT" "$SCRATCH/seeded.json"

node scripts/copy-migrations.mjs >/dev/null
export WAITRON_MIGRATIONS_DIR="$SERVER_DIR/dist/drizzle"
WAITRON_DEV_HOUR_RELEASE="$(cd "$REPO" && node --input-type=module -e \
  'import { readBuildHourRelease } from "./scripts/generate-hour-release.mjs"; console.log(JSON.stringify(readBuildHourRelease({ cwd: process.cwd() })))')"
export WAITRON_DEV_HOUR_RELEASE
export WAITRON_CLOUD_ORIGIN="$CLOUD_ORIGIN"
export WAITRON_CUSTOMER_MENU_APP_DIR="$CUSTOMER_APP"
export WAITRON_CUSTOMER_MENU_SOCKET="$CUSTOMER_SOCKET"

start_server() {
  local entry=(src/bin.ts)
  if [ "${FLOOD_MEASURE_MODE:-}" = guest ]; then
    entry=(scripts/a1751/guest-order-host.ts "$SCRATCH/seeded.json")
  fi
  if [ -S "$CUSTOMER_SOCKET" ]; then unlink "$CUSTOMER_SOCKET"; fi
  node --import tsx --import ./scripts/dev-hour-release.mjs \
    --env-file="$WAITRON_DEV_ENV_FILE" \
    --env-file-if-exists="$WAITRON_STATE_DIR/secrets.env" \
    --env-file-if-exists="$WAITRON_STATE_DIR/trading.env" \
    "${entry[@]}" >>"$SCRATCH/server.log" 2>&1 &
  SERVER_PID=$!
  echo "server pid $SERVER_PID"
  for _ in $(seq 1 120); do
    curl -s -o /dev/null "http://127.0.0.1:$PORT/api/till" && return 0
    kill -0 "$SERVER_PID" 2>/dev/null || { tail -50 "$SCRATCH/server.log"; return 1; }
    sleep 1
  done
  echo "the server never answered" >&2
  return 1
}

# Pictures are drawn once and then served from memory, so every window starts on a fresh server.
WINDOWS="quiet-1 flood-1 quiet-2 flood-2"
[ "${FLOOD_MEASURE_MODE:-}" = control ] && WINDOWS="quiet-1 flood-1"
if [ "${FLOOD_MEASURE_MODE:-}" = guest ] && [ "${FLOOD_MEASURE_BURST:-}" != off ]; then
  WINDOWS="$WINDOWS quiet-3 burst"
fi
DRIVER_STATUS=0
unset FLOOD_MEASURE_COLLECTION_PER_MINUTE
for name in $WINDOWS; do
  if [ "$name" = burst ]; then export FLOOD_MEASURE_COLLECTION_PER_MINUTE=600; fi
  echo "== $name: starting the server"
  start_server || { DRIVER_STATUS=1; break; }
  "$TSX" scripts/a1751/flood-measure.ts window "$name" "$SCRATCH/seeded.json" "$CUSTOMER_SOCKET" "$RESULTS" ||
    DRIVER_STATUS=$?
  stop_pid "$SERVER_PID"
  SERVER_PID=""
  [ "$DRIVER_STATUS" -eq 0 ] || break
done

if [ "$DRIVER_STATUS" -eq 0 ] && [ "${FLOOD_MEASURE_MODE:-}" = guest ]; then
  "$TSX" scripts/a1751/flood-measure.ts held "$WAITRON_VENUE_DIR" "$RESULTS" || DRIVER_STATUS=$?
fi
[ "$DRIVER_STATUS" -ne 0 ] || "$TSX" scripts/a1751/flood-measure.ts report "$RESULTS" || DRIVER_STATUS=$?
cp "$SCRATCH/server.log" "$SCRATCH/stand-in.log" "$RESULTS/" || true
exit "$DRIVER_STATUS"
