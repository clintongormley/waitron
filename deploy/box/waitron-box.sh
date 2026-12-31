#!/usr/bin/env bash
# The box's host side of app requests: one request line in on stdin, one JSON line out
# on stdout, run as root by waitron-box@.service for each connection to /run/waitron-box/box.sock.
#
#   waitron-box.sh --network-monitor     observe outside network changes
#   waitron-box.sh <instance>            answer a host request
#   waitron-box.sh --restore <instance>  the unit's ExecStopPost: start again a time service the
#                                        instance stopped, after any end of it (a kill included)
#
set -u
export LC_ALL=C

# The prefix is a test folder and is empty on a box.
STATE_DIR="${WAITRON_TEST_HOST_ROOT:-}/run/waitron-box-state"
NTP_UNITS_DIRS="${WAITRON_TEST_HOST_ROOT:-}/etc/systemd/ntp-units.d ${WAITRON_TEST_HOST_ROOT:-}/run/systemd/ntp-units.d ${WAITRON_TEST_HOST_ROOT:-}/usr/local/lib/systemd/ntp-units.d ${WAITRON_TEST_HOST_ROOT:-}/usr/lib/systemd/ntp-units.d"
UPTIME_FILE="${WAITRON_TEST_HOST_ROOT:-}/proc/uptime"
TIMESYNC_CLOCK="${WAITRON_TEST_HOST_ROOT:-}/var/lib/systemd/timesync/clock"
TIMESYNC_SYNCHRONIZED="${WAITRON_TEST_HOST_ROOT:-}/run/systemd/timesync/synchronized"
READ_SECONDS="${WAITRON_TEST_READ_SECONDS:-5}"
TAG_HOST="${WAITRON_TEST_HOST_ROOT:-}/opt/waitron-host/box/name-tag-host.mjs"
NETWORK_HOST="${WAITRON_TEST_HOST_ROOT:-}/opt/waitron-host/box/network-host.mjs"
NETWORK_CHANGE="${WAITRON_TEST_HOST_ROOT:-}/opt/waitron-host/box/network-change.mjs"
HOST_DIR="${WAITRON_HOST_DIR:-${WAITRON_TEST_HOST_ROOT:-}/opt/waitron-host}"
STORAGE_HOST="$HOST_DIR/box/storage/storage-host.mjs"
SYSTEM_HOST="$HOST_DIR/box/system-update/system/system-host.mjs"
SYSTEM_DATE="${WAITRON_TEST_HOST_ROOT:-}/etc/waitron-system"
HOST_NODE="$HOST_DIR/node/bin/node"

# 2024-10-28T00:00:00Z and 2100-01-01T00:00:00Z, in milliseconds.
FIRST_TARGET_MS=1730073600000
END_TARGET_MS=4102444800000
UNIT_NAME='^[A-Za-z0-9@._:-]+$'
TARGET='^[1-9][0-9]{12}$'
REQUESTER='^\{[ -~]*\}$'
UPGRADE_PERMISSION='^\{"version":"[0-9.]+","personId":"[A-Za-z0-9_-]{1,128}","at":"[0-9TZ:.-]+"\}$'
UPGRADE_WAITING='^\{"installed":"[0-9A-Za-z.-]+","version":"[0-9A-Za-z.-]+","since":"[0-9TZ:.-]+","reason":"[a-z]+"(,"failedAt":"[0-9TZ:.-]+")?\}$'

answer() { printf '%s\n' "$1"; }
refuse() { answer "{\"ok\":false,\"reason\":\"$1\"}"; }

# Every unit named in every ntp-units.d list. Unlike systemd-timedated, a list in /etc does not
# hide a same-named list in /usr/lib here: a unit any list names is one root may stop and start.
listed_units() {
  local dir file unit
  for dir in $NTP_UNITS_DIRS; do
    for file in "$dir"/*.list; do
      [ -f "$file" ] || continue
      while read -r unit || [ -n "$unit" ]; do
        case "$unit" in "" | "#"*) continue ;; esac
        [[ $unit =~ $UNIT_NAME ]] && printf '%s\n' "$unit"
      done < "$file"
    done
  done
}

is_listed() {
  local unit
  while IFS= read -r unit; do [ "$unit" = "$1" ] && return 0; done < <(listed_units)
  return 1
}

active_units() {
  local unit
  while IFS= read -r unit; do
    systemctl is-active --quiet "$unit" && printf '%s\n' "$unit"
  done < <(listed_units)
  return 0
}

ntp_property() {
  timedatectl show -p NTP -p NTPSynchronized 2> /dev/null | while IFS='=' read -r key value; do
    [ "$key" = "$1" ] && printf '%s' "$value"
  done
}

uptime_ms() {
  local up seconds fraction
  read -r up _ < "$UPTIME_FILE"
  seconds="${up%.*}"
  fraction="${up#*.}000"
  printf '%s' $((10#$seconds * 1000 + 10#${fraction:0:3}))
}

# Starts every unit the instance's marker names that is a listed time service. A marker the
# handler did not write names nothing root should start, hence the list check. The marker keeps
# the units that would not start, so the unit's ExecStopPost tries them again.
restore() {
  local marker="$STATE_DIR/stopped.$1" unit failed=""
  [ -f "$marker" ] || return 0
  while IFS= read -r unit; do
    is_listed "$unit" || continue
    systemctl start "$unit" > /dev/null 2>&1 || failed="$failed$unit"$'\n'
  done < "$marker"
  if [ -n "$failed" ]; then
    printf '%s' "$failed" > "$marker"
  else
    rm -f "$marker"
  fi
}

upgrade_status() {
  local box="${WAITRON_DIR:-/opt/waitron}" result=null waiting permission system extra=""
  local file="$box.upgrade-result.json" marker
  if [ -f "$file" ] \
    && { ! result="$(head -c 2049 -- "$file")" || [ -z "$result" ] || [ "${#result}" -gt 2048 ]; }; then
    refuse host_failed
    return
  fi
  waiting="$(head -c 512 -- "$box.upgrade-waiting.json" 2> /dev/null)"
  [[ $waiting =~ $UPGRADE_WAITING ]] || waiting=null
  permission="$(head -c 513 -- "$box.upgrade-permission.json" 2> /dev/null)"
  if [[ ${#permission} -le 512 && $permission =~ $UPGRADE_PERMISSION ]]; then
    extra=",\"permission\":$permission"
  fi
  for marker in "$box.upgrades"/*/attempt.json; do
    if [ -f "$marker" ]; then
      extra+=',"installing":true'
      break
    fi
  done
  grep -qs '"state":"trial"' "$box.system-update.json" && extra+=',"trial":true'
  system="$(head -c 11 -- "$SYSTEM_DATE" 2> /dev/null)"
  [[ $system =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && extra+=",\"system\":\"$system\""
  answer "{\"ok\":true,\"result\":$result,\"waiting\":$waiting$extra}"
}

# deploy/waitron.sh names the drives only when one of these exists; keep the two in step.
storage_node() {
  if command -v node >/dev/null 2>&1; then printf 'node'; return 0; fi
  [ -x "$HOST_NODE" ] && printf '%s' "$HOST_NODE"
}

upgrade_settings() (
  local box="${WAITRON_DIR:-/opt/waitron}" reply
  if [ "$1" != read-upgrade-settings ]; then
    umask 077
    exec 9>"$box.upgrade-settings.lock" || { refuse host_failed; return; }
    if ! flock -n 9; then refuse busy; return; fi
  fi
  if reply="$("$HOST_NODE" "$HOST_DIR/box/upgrades/cli.mjs" "$1" "$box" "${@:2}")"; then
    answer "$reply"
  else
    refuse host_failed
  fi
)

clock_status() {
  local ntp synced unit unit_json=null service last=null
  ntp="$(ntp_property NTP)"
  synced="$(ntp_property NTPSynchronized)"
  unit="$(active_units | head -n 1)"
  if [ "$ntp" != yes ]; then
    service=off
  elif [ -z "$unit" ]; then
    service=stopped
  else
    service=on
  fi
  [ -n "$unit" ] && unit_json="\"$unit\""
  [ -e "$TIMESYNC_SYNCHRONIZED" ] && last="$(date -r "$TIMESYNC_SYNCHRONIZED" +%s%3N 2> /dev/null)"
  [[ $last =~ ^[0-9]+$ ]] || last=null
  answer "{\"ok\":true,\"service\":\"$service\",\"unit\":$unit_json,\"synchronised\":$([ "$synced" = yes ] && echo true || echo false),\"lastSyncAt\":$last,\"nowMs\":$(date +%s%3N)}"
}

valid_requester() {
  [ ${#1} -le 512 ] && [[ $1 =~ $REQUESTER ]]
}

power_off() {
  local requester="$1"
  if ! valid_requester "$requester"; then
    refuse requester_invalid
    return
  fi
  logger -t waitron-box "poweroff requester=$requester"
  if systemctl poweroff --no-block > /dev/null; then
    answer '{"ok":true}'
  else
    refuse host_failed
  fi
}

clock_set() {
  local instance="$1" target="$2" requester="$3" arrived="$4" units unit target_ms seconds millis before after
  if ! [[ $target =~ $TARGET ]] || [ $((10#$target)) -lt $FIRST_TARGET_MS ] || [ $((10#$target)) -ge $END_TARGET_MS ]; then
    refuse target_invalid
    return
  fi
  if ! valid_requester "$requester"; then
    refuse requester_invalid
    return
  fi
  if [ "$(ntp_property NTPSynchronized)" = yes ]; then
    refuse synchronised
    return
  fi
  mkdir -p -m 0700 "$STATE_DIR"
  exec 9> "$STATE_DIR/set.lock"
  if ! flock -n 9; then
    refuse busy
    return
  fi
  logger -t waitron-box "clock.set target=$target requester=$requester"
  units="$(active_units)"
  printf '%s\n' "$units" > "$STATE_DIR/stopped.$instance"
  trap 'restore "$instance"' EXIT
  trap 'exit 143' TERM INT HUP
  while IFS= read -r unit; do
    [ -n "$unit" ] && systemctl stop "$unit" > /dev/null 2>&1
  done <<< "$units"
  target_ms=$((10#$target + $(uptime_ms) - arrived))
  seconds=$((target_ms / 1000))
  millis="$(printf '%03d' $((target_ms % 1000)))"
  before="$(date +%s%3N)"
  if ! timedatectl set-time "@$seconds.$millis" >&2; then
    restore "$instance"
    refuse set_failed
    return
  fi
  [ -e "$TIMESYNC_CLOCK" ] && touch -d "@$seconds.$millis" "$TIMESYNC_CLOCK" >&2
  after="$(date +%s%3N)"
  restore "$instance"
  answer "{\"ok\":true,\"beforeMs\":$before,\"afterMs\":$after}"
}

clock_sync_on() {
  mkdir -p -m 0700 "$STATE_DIR"
  exec 9> "$STATE_DIR/set.lock"
  if ! flock -n 9; then
    refuse busy
    return
  fi
  logger -t waitron-box "clock.sync-on"
  if ! timedatectl set-ntp true >&2; then
    refuse sync_on_failed
    return
  fi
  answer '{"ok":true}'
}

# Restarts the running time service, which then asks its servers at once rather than after its
# own growing wait. Never past a clock saved ahead of now: by its man page, a starting timesyncd
# advances a clock that is before its saved file's time, which would undo a correction to an
# earlier time.
clock_retry() {
  local units unit saved ntp="" synced="" key value
  mkdir -p -m 0700 "$STATE_DIR"
  exec 9> "$STATE_DIR/set.lock"
  if ! flock -n 9; then
    refuse busy
    return
  fi
  # A unit named in two lists is listed twice.
  units="$(active_units | sort -u)"
  # One read, after the listing, so a service that synchronised meanwhile is not restarted.
  while IFS='=' read -r key value; do
    case "$key" in
      NTP) ntp="$value" ;;
      NTPSynchronized) synced="$value" ;;
    esac
  done < <(timedatectl show -p NTP -p NTPSynchronized 2> /dev/null)
  if [ "$synced" = yes ]; then
    refuse synchronised
    return
  fi
  if [ "$ntp" != yes ] || [ "$synced" != no ] || [ -z "$units" ]; then
    refuse not_running
    return
  fi
  if [ -e "$TIMESYNC_CLOCK" ]; then
    saved="$(date -r "$TIMESYNC_CLOCK" +%s%3N 2> /dev/null)"
    if ! [[ $saved =~ ^[0-9]+$ ]] || [ "$saved" -gt "$(date +%s%3N)" ]; then
      refuse saved_time_ahead
      return
    fi
  fi
  while IFS= read -r unit; do
    if ! systemctl restart "$unit" > /dev/null 2>&1; then
      refuse restart_failed
      return
    fi
  done <<< "$units"
  answer '{"ok":true}'
}

network_monitor() {
  # Setting the box's date must not move the observer's grace or retry waits.
  local monitor_pid waiter_pid="" dirty=1 due retry=1 state rc line was_running=0
  due=$(( $(uptime_ms) + 1000 ))
  exec 3< <(exec stdbuf -oL nmcli monitor)
  monitor_pid=$!
  trap '[ -z "$waiter_pid" ] || { kill "$waiter_pid" 2>/dev/null || true; wait "$waiter_pid" 2>/dev/null || true; }; kill "$monitor_pid" 2>/dev/null || true; wait "$monitor_pid" 2>/dev/null || true; exec 3<&-' EXIT
  trap 'exit 143' TERM INT HUP
  while :; do
    if [ -n "$waiter_pid" ] && ! kill -0 "$waiter_pid" 2>/dev/null; then
      wait "$waiter_pid"; rc=$?
      waiter_pid=""
      if [ "$rc" = 0 ]; then
        retry=1
        [ "$was_running" = 0 ] || dirty=1
      else
        dirty=1
        due=$(( $(uptime_ms) + retry * 1000 ))
        retry=$((retry * 2))
        [ "$retry" -le 60 ] || retry=60
      fi
    fi
    if [ -z "$waiter_pid" ] && [ "$dirty" = 1 ] && [ "$(uptime_ms)" -ge "$due" ]; then
      if state="$(systemctl show --property=ActiveState --value waitron-network-change.service)"; then
        was_running=0
        case "$state" in active|activating|deactivating) was_running=1 ;; esac
        dirty=0
        systemctl start waitron-network-change.service &
        waiter_pid=$!
      else
        due=$(( $(uptime_ms) + retry * 1000 ))
        retry=$((retry * 2))
        [ "$retry" -le 60 ] || retry=60
      fi
    fi
    if IFS= read -r -t 1 line <&3; then
      dirty=1
    else
      # Bash 3 gives timeout and EOF the same status; check the owned producer.
      if ! kill -0 "$monitor_pid" 2>/dev/null; then
        printf '%s\n' 'Wi-Fi change observer stopped.' >&2
        exit 1
      fi
    fi
  done
}

main() {
  local instance line rc arrived began budget duration rest target requester reply node storage_host read_limit=701
  if [ "${1:-}" = --network-monitor ]; then network_monitor; fi
  if [ "${1:-}" = --network-change ]; then
    umask 077
    mkdir -p -m 0700 "$STATE_DIR"
    exec 9> "$STATE_DIR/network.lock"
    flock -w 15 9 || exit 1
    exec node "$NETWORK_CHANGE"
  fi
  if [ "${1:-}" = --restore ]; then
    instance="${2:-}"
    [[ $instance =~ $UNIT_NAME ]] || exit 2
    restore "$instance"
    exit 0
  fi
  instance="${1:-}"
  [[ $instance =~ $UNIT_NAME ]] || exit 2
  { [ -f "$TAG_HOST" ] || [ -f "$NETWORK_HOST" ]; } && read_limit=4097
  began="$(uptime_ms)"
  IFS= read -r -t "$READ_SECONDS" -n "$read_limit" line
  rc=$?
  arrived="$(uptime_ms)"
  if [ "$rc" -gt 128 ] || { [ "$rc" -ne 0 ] && [ -z "$line" ]; } || [ ${#line} -gt 4096 ]; then
    refuse request_invalid
    exit 0
  fi
  if [ "${2:-}" = --bounded ]; then
    arrived="$3"
  elif [[ "$line" != "disk.master_slot "* || ! -f "$TAG_HOST" ]]; then
    # Ordinary requests must end before their clients time out. Keys travel on stdin.
    budget=$((14000 - (arrived - began)))
    [ "$budget" -gt 0 ] || exit 124
    printf -v duration '%d.%03ds' "$((budget / 1000))" "$((budget % 1000))"
    exec timeout -k 1s "$duration" "$BASH" "$0" "$instance" --bounded "$arrived" < <(printf '%s\n' "$line")
  fi
  if [[ "$line" = "disk.status" || "$line" = "tag.write "* || "$line" = "disk.master_slot "* ]] && [ -f "$TAG_HOST" ]; then
    if [[ "$line" != "disk.status" ]]; then
      mkdir -p -m 0700 "$STATE_DIR"
      exec 9> "$STATE_DIR/tag.lock"
      if ! flock -n 9; then refuse busy; exit 0; fi
    fi
    if reply="$(printf '%s' "$line" | node "$TAG_HOST")"; then answer "$reply"; else refuse host_failed; fi
    exit 0
  fi
  if [[ "$line" = "network.read "* || "$line" = "network.scan "* || "$line" = "network.join "* || "$line" = "network.forget "* ]] && [ -f "$NETWORK_HOST" ]; then
    if [[ "$line" != "network.read "* ]]; then
      umask 077
      mkdir -p -m 0700 "$STATE_DIR"
      exec 9> "$STATE_DIR/network.lock"
      if ! flock -n 9; then refuse busy; exit 0; fi
    fi
    if reply="$(printf '%s' "$line" | node "$NETWORK_HOST")"; then answer "$reply"; else refuse host_failed; fi
    exit 0
  fi
  if [[ "$line" = "storage.list "* || "$line" = "storage.release "* ]] && [ -f "$STORAGE_HOST" ] && node="$(storage_node)"; then
    umask 077
    mkdir -p -m 0700 "$STATE_DIR"
    exec 9> "$STATE_DIR/storage.lock"
    if ! flock -n 9; then refuse busy; exit 0; fi
    # Handed to node resolved: given the link, an install renaming a new set's link over
    # box/storage as node starts makes the module's entry check see two folders and answer nothing.
    if storage_host="$(readlink -f -- "$STORAGE_HOST")" \
      && reply="$(printf '%s' "$line" | "$node" "$storage_host")"; then
      answer "$reply"
    else
      refuse host_failed
    fi
    exit 0
  fi
  if [[ "$line" = "system.read "* || "$line" = "system.prepare "* || "$line" = "system.restart "* ]] && [ -f "$SYSTEM_HOST" ] && [ -f "$SYSTEM_DATE" ]; then
    if [[ "$line" != "system.read "* ]]; then
      umask 077
      mkdir -p -m 0700 "$STATE_DIR"
      exec 9> "$STATE_DIR/system.lock"
      if ! flock -n 9; then refuse busy; exit 0; fi
    fi
    # Resolved first, as for box/storage above.
    if reply="$(printf '%s' "$line" | node "$(readlink -f -- "$SYSTEM_HOST")")"; then answer "$reply"; else refuse host_failed; fi
    exit 0
  fi
  if [ ${#line} -gt 700 ]; then refuse request_invalid; exit 0; fi
  case "$line" in
    clock.status) clock_status ;;
    upgrade.status) upgrade_status ;;
    "upgrade.permission "*) upgrade_settings upgrade-permission "${line#upgrade.permission }" ;;
    upgrade.settings) upgrade_settings read-upgrade-settings ;;
    "upgrade.settings.set "*) upgrade_settings save-upgrade-settings "${line#upgrade.settings.set }" ;;
    clock.sync-on) clock_sync_on ;;
    clock.retry) clock_retry ;;
    "poweroff "*) power_off "${line#poweroff }" ;;
    "clock.set "*)
      rest="${line#clock.set }"
      target="${rest%% *}"
      requester=""
      [ "$target" != "$rest" ] && requester="${rest#* }"
      clock_set "$instance" "$target" "$requester" "$arrived"
      ;;
    *) refuse unknown_request ;;
  esac
  exit 0
}

main "$@"
