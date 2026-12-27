#!/bin/sh
set -eu
umask 077

if [ "${1-}" = idle ]; then
  reply=$(curl -q --noproxy '*' -fsS --max-time 10 --resolve waitron.local:443:127.0.0.1 \
    --cacert "$HOME/box-ca.pem" -w '\n%{http_code}' https://waitron.local/public/availability)
  if printf '%s\n' "$reply" | jq -se 'length == 2 and .[1] == 200 and .[0].available == true' >/dev/null; then
    exec labwc --exit
  fi
  exit
fi

ca="$HOME/box-ca.pem"
fetch_authority() {
  curl -q --noproxy '*' -fsS --max-time 10 http://127.0.0.1/ca.crt
}

verify() {
  code=$(curl -q --noproxy '*' -sS --max-time 10 --resolve waitron.local:443:127.0.0.1 \
    --header 'Accept: text/html' --cacert "$1" -o /dev/null -w '%{http_code}' https://waitron.local/box-screen) || return $?
  # A restored box serves its clock confirmation page with HTTP 503.
  case "$code" in 2??|3??|503) ;; *) return 22 ;; esac
}

watch_authority() {
  candidate="$profile/candidate.pem"
  # The local file can change before the server starts using its new certificate.
  while sleep 10 && kill -0 "$$" 2>/dev/null; do
    fetch_authority > "$candidate" || continue
    cmp -s "$ca" "$candidate" && continue
    verify "$candidate" || continue
    kill -0 "$$" 2>/dev/null || return 0
    touch "$profile/restarting"
    labwc --exit
    return
  done
}

if [ "${1-}" = browser ]; then
  # The service restarts the entire session, including after a browser crash.
  trap '[ -n "${profile:-}" ] && [ -f "$profile/restarting" ] || labwc --exit' EXIT
  set --
  if [ -z "${SCREEN_URL:-}" ]; then
    profile=$(mktemp -d "${TMPDIR:-/tmp}/screen.XXXXXXXX")
    set -- "--user-data-dir=$profile" --disk-cache-size=33554432 --user-agent=WaitronBox
    # A new timer expires even on an untouched screen. Only a resume marks this profile used.
    used="$profile/used" swayidle timeout 1 true resume 'touch "$used"' \
      timeout 600 '[ -f "$used" ] && '"$0 idle" &
    # Let the short timer arm before Chromium can accept input.
    sleep 1
    watch_authority &
  fi
  chromium --ozone-platform=wayland --kiosk --hide-crash-restore-bubble \
    --no-first-run --no-default-browser-check --no-proxy-server "$@" \
    '--host-resolver-rules=MAP waitron.local 127.0.0.1' "${SCREEN_URL:-https://waitron.local/box-screen}"
  exit
fi

# The installer serves its own local page before the box has a certificate.
if [ -n "${SCREEN_URL:-}" ]; then
  exec labwc -s "$0 browser"
fi

# Leave the startup display in place until the box answers over verified HTTPS.
fetch_authority > "$ca"
verify "$ca"

db="$HOME/.pki/nssdb"
mkdir -p "$db"
# This dedicated screen account trusts only the current box authority.
for file in cert9.db key4.db pkcs11.txt; do
  if [ -f "$db/$file" ]; then unlink "$db/$file"; fi
done
certutil -N -d "sql:$db" --empty-password
certutil -A -d "sql:$db" -n Waitron -t 'C,,' -a < "$ca"

exec labwc -s "$0 browser"
