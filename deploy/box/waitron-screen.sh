#!/bin/sh
set -eu
umask 077

# Leave the startup display in place until the box answers over verified HTTPS.
ca="$HOME/box-ca.pem"
curl -q --noproxy '*' -fsS --max-time 10 http://127.0.0.1/ca.crt > "$ca"
curl -q --noproxy '*' -fsS --max-time 10 --resolve waitron.local:443:127.0.0.1 \
  --cacert "$ca" https://waitron.local/ > /dev/null

db="$HOME/.pki/nssdb"
mkdir -p "$db"
if [ ! -f "$db/cert9.db" ]; then
  certutil -N -d "sql:$db" --empty-password
fi
if certutil -L -d "sql:$db" -n Waitron > /dev/null 2>&1; then
  certutil -D -d "sql:$db" -n Waitron
fi
certutil -A -d "sql:$db" -n Waitron -t 'C,,' -a < "$ca"

exec cage -- chromium --ozone-platform=wayland --kiosk --hide-crash-restore-bubble \
  --no-first-run --no-default-browser-check --no-proxy-server \
  '--host-resolver-rules=MAP waitron.local 127.0.0.1' https://waitron.local/
