#!/bin/sh
set -eu
umask 077

if [ "${1-}" = browser ]; then
  # The service restarts the entire session, including after a browser crash.
  trap 'labwc --exit' EXIT
  chromium --ozone-platform=wayland --kiosk --hide-crash-restore-bubble \
    --no-first-run --no-default-browser-check --no-proxy-server \
    '--host-resolver-rules=MAP waitron.local 127.0.0.1' "${SCREEN_URL:-https://waitron.local/box-screen}"
  exit
fi

# The installer serves its own local page before the box has a certificate.
if [ -n "${SCREEN_URL:-}" ]; then
  exec labwc -s "$0 browser"
fi

# Leave the startup display in place until the box answers over verified HTTPS.
ca="$HOME/box-ca.pem"
curl -q --noproxy '*' -fsS --max-time 10 http://127.0.0.1/ca.crt > "$ca"
code=$(curl -q --noproxy '*' -sS --max-time 10 --resolve waitron.local:443:127.0.0.1 \
  --header 'Accept: text/html' --cacert "$ca" -o /dev/null -w '%{http_code}' https://waitron.local/box-screen)
# A restored box serves its clock confirmation page with HTTP 503.
case "$code" in 2??|3??|503) ;; *) exit 22 ;; esac

db="$HOME/.pki/nssdb"
mkdir -p "$db"
# This dedicated screen account trusts only the current box authority.
for file in cert9.db key4.db pkcs11.txt; do
  if [ -f "$db/$file" ]; then unlink "$db/$file"; fi
done
certutil -N -d "sql:$db" --empty-password
certutil -A -d "sql:$db" -n Waitron -t 'C,,' -a < "$ca"

exec labwc -s "$0 browser"
