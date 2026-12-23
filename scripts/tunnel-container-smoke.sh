#!/bin/sh
set -eu
name=waitron-tunnel-smoke-$(date +%s)-$$
image=${1:-$name:local}
scratch=$(mktemp -d)
stack() {
  COMPOSE_PROFILES= docker compose -f deploy/compose.yml -f "$scratch/override.yml" -p "$name" "$@"
}
cleanup() {
  if [ -f "$scratch/override.yml" ]; then stack down --volumes --remove-orphans >/dev/null 2>&1 || :; fi
  for part in peer gateway previous staff customer; do docker rm -f "$name-$part" >/dev/null 2>&1 || :; done
  for part in control keys; do docker volume rm "$name-$part" >/dev/null 2>&1 || :; done
  docker network rm "$name" >/dev/null 2>&1 || :
  if [ "$image" = "$name:local" ]; then docker image rm "$image" >/dev/null 2>&1 || :; fi
  rm -rf "$scratch"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
wait_for() {
  for attempt in $(seq 1 40); do
    if "$@"; then return 0; fi
    sleep 1
  done
  docker logs "$name-peer" >&2
  return 1
}
COMPOSE_PROFILES= docker compose -f deploy/compose.yml config --format json > "$scratch/default.json"
jq -e '
  .services as $s | $s.tunnel as $t |
  $s.app.environment.WAITRON_STAFF_SOCKET == "/var/lib/waitron/tunnel/staff.sock" and
  $s.app.environment.WAITRON_CUSTOMER_MENU_SOCKET == "/var/lib/waitron/tunnel/customer-menu.sock" and
  ($t.profiles // [] | length) == 0 and
  $t.cap_add == ["NET_ADMIN"] and $t.cap_drop == ["ALL"] and
  $t.group_add == ["10001"] and
  $t.read_only == true and $t.security_opt == ["no-new-privileges:true"] and
  $t.sysctls["net.ipv4.ip_forward"] == "0" and
  ($t.ports // [] | length) == 0 and $t.network_mode == null and
  ($t.networks | keys) == ["tunnel"] and
  ($t.extra_hosts // [] | length) == 0 and
  ([$t.volumes[].target] | sort) == ["/control", "/keys"] and
  ([$t.volumes[] | select(.target == "/control") | .source] ==
   [$s.app.volumes[] | select(.target == "/var/lib/waitron/tunnel") | .source]) and
  all($s.app.volumes[]; .source | endswith("tunnel_keys") | not) and
  ($s.app.cap_add // [] | length) == 0
' "$scratch/default.json" >/dev/null || {
  echo 'Default Compose must put the staff socket in the shared control volume and isolate the companion.' >&2
  exit 1
}
printf '%s\n' 'PASS default Compose shares the listener sockets and isolates privileges, keys and networking'
if [ "$image" = "$name:local" ]; then docker build -f deploy/tunnel/Dockerfile -t "$image" .; fi
docker network create "$name" >/dev/null
docker run -d --name "$name-gateway" --network "$name" --cap-add NET_ADMIN --entrypoint sh "$image" -c '
  umask 077
  wg genkey > /keys/gateway.key
  wg pubkey < /keys/gateway.key > /keys/gateway.pub
  exec sleep infinity
' >/dev/null
gateway_ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$name-gateway")
wait_for docker exec "$name-gateway" test -s /keys/gateway.pub
gateway_key=$(docker exec "$name-gateway" cat /keys/gateway.pub)
cat > "$scratch/override.yml" <<YAML
services:
  app:
    image: "$image"
    container_name: "$name-staff"
    user: "10001:10001"
    healthcheck:
      disable: true
    entrypoint: ["sh", "-ec"]
    command: ['exec socat "UNIX-LISTEN:\$\$WAITRON_STAFF_SOCKET,mode=0660,fork" EXEC:/bin/cat']
  tunnel:
    image: "$image"
    container_name: "$name-peer"
volumes:
  tunnel_control:
    name: "$name-control"
  tunnel_keys:
    name: "$name-keys"
networks:
  tunnel:
    name: "$name"
    external: true
YAML
stack up -d --no-deps tunnel
wait_for docker exec "$name-peer" test -s /control/public-key
peer_key=$(docker exec "$name-peer" cat /control/public-key)
docker exec --user 10001:10001 "$name-peer" sh -c '
  set -e
  test -r /control/public-key
  test ! -r /keys/private-key
  umask 022
  printf probe > /control/app-write-probe
'
[ "$(docker exec "$name-peer" cat /control/app-write-probe)" = probe ]
docker exec --user 10001:10001 "$name-peer" rm /control/app-write-probe
if docker exec "$name-peer" ip link show wg-cloud 2>/dev/null; then exit 1; fi
[ "$(docker exec "$name-peer" stat -c %a /keys/private-key)" = 600 ]
docker exec "$name-peer" test ! -e /control/peer.json
configure_gateway() {
  docker exec "$name-gateway" sh -ec '
  ip link add wg-cloud type wireguard
  ip address add 10.77.17.1/32 dev wg-cloud
  wg set wg-cloud private-key /keys/gateway.key listen-port 51820 peer "$1" allowed-ips 10.77.17.2/32
  ip link set wg-cloud up
  ip route add 10.77.17.2/32 dev wg-cloud
' sh "$peer_key"
}
configure_gateway
printf '{"address":"10.77.17.2","gatewayPublicKey":"%s","endpoint":"%s:51820"}\n' "$gateway_key" "$name-gateway" > "$scratch/peer.json"
sed "s/$name-gateway:51820/unresolvable.invalid:51820/" "$scratch/peer.json" > "$scratch/unavailable.json"
docker cp "$scratch/unavailable.json" "$name-peer:/control/peer.json" >/dev/null
failed_endpoint() { docker logs "$name-peer" > "$scratch/failure.log" 2>&1 || return 1; grep -q unresolvable.invalid "$scratch/failure.log"; }
wait_for failed_endpoint
[ "$(docker inspect -f '{{.RestartCount}}' "$name-peer")" = 0 ]
docker exec "$name-peer" test ! -e /keys/wg.conf
docker cp "$scratch/peer.json" "$name-peer:/control/peer.json" >/dev/null
request() { docker exec "$name-gateway" sh -c 'printf staff-only | timeout 3 socat - TCP4:10.77.17.2:443,connect-timeout=2'; }
connected() { [ "$(request)" = staff-only ]; }
gateway_handshake() {
  docker exec "$name-gateway" wg show wg-cloud latest-handshakes | awk '{print $2}'
}
has_handshake() { [ "$(gateway_handshake)" -gt 0 ]; }
wait_for has_handshake
before_socket=$(request 2>&1) || :
case "$before_socket" in
  *"Connection refused"*) ;;
  *)
    printf '%s\n' 'FAIL the staff forwarder accepted traffic before the app socket existed' "$before_socket" >&2
    docker logs "$name-peer" >&2
    exit 1
    ;;
esac
printf '%s\n' 'PASS staff forwarding waits for the app socket'
stack up -d --no-deps app
wait_for docker exec "$name-peer" test -S /control/staff.sock
wait_for connected
printf '%s\n' 'PASS gateway TCP stream reaches only staff upstream'
peer_ifindex=$(docker exec "$name-peer" cat /sys/class/net/wg-cloud/ifindex)
handshake=$(gateway_handshake)
replaced_at=$(date +%s)
[ "$handshake" -gt 0 ] && [ "$((replaced_at - handshake))" -le 30 ] || {
  printf '%s\n' "Expected a recent handshake before gateway replacement, got $handshake" >&2
  exit 1
}
docker exec "$name-gateway" ip link del wg-cloud
configure_gateway
[ "$(gateway_handshake)" = 0 ]
# Reading tunnel state keeps the peer idle until it starts a new handshake.
until [ "$(gateway_handshake)" -gt 0 ] 2>/dev/null; do
  if [ "$(($(date +%s) - replaced_at))" -ge 90 ]; then
    docker logs "$name-peer" >&2
    printf '%s\n' 'FAIL no new handshake after 90 seconds with the peer idle' >&2
    exit 1
  fi
  sleep 1
done
connected
elapsed=$(($(date +%s) - replaced_at))
[ "$elapsed" -le 90 ]
[ "$(docker exec "$name-peer" cat /sys/class/net/wg-cloud/ifindex)" = "$peer_ifindex" ]
printf '%s\n' "PASS idle peer recovered the staff stream in ${elapsed}s with the original interface"
docker rename "$name-gateway" "$name-previous"
docker exec "$name-previous" ip link del wg-cloud
docker run -d --name "$name-gateway" --network "$name" --cap-add NET_ADMIN \
  --entrypoint sleep "$image" infinity >/dev/null
new_ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$name-gateway")
[ "$new_ip" != "$gateway_ip" ]
docker exec "$name-previous" cat /keys/gateway.key |
  docker exec -i "$name-gateway" sh -ec 'umask 077; cat > /keys/gateway.key'
configure_gateway
moved_at=$(date +%s)
until has_handshake; do
  if [ "$(($(date +%s) - moved_at))" -ge 270 ]; then
    docker exec "$name-peer" wg show wg-cloud endpoints >&2
    printf '%s\n' "FAIL no handshake at $new_ip after moving the gateway from $gateway_ip" >&2
    exit 1
  fi
  sleep 3
done
connected
[ "$(docker exec "$name-peer" cat /sys/class/net/wg-cloud/ifindex)" = "$peer_ifindex" ]
[ "$(docker inspect -f '{{.RestartCount}}' "$name-peer")" = 0 ]
printf '%s\n' "PASS staff traffic followed the gateway from $gateway_ip to $new_ip without restarting"
docker exec "$name-gateway" ip address add 10.77.17.3/32 dev wg-cloud
if docker exec "$name-gateway" sh -c 'printf denied | timeout 3 socat - TCP4:10.77.17.2:443,bind=10.77.17.3,connect-timeout=1'; then exit 1; fi
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=staff.example.test \
  -addext 'subjectAltName=DNS:staff.example.test' -keyout "$scratch/customer.key" \
  -out "$scratch/customer.crt" >/dev/null 2>&1
chmod 644 "$scratch/customer.key"
docker run -d --name "$name-customer" --network none --user 10001:10001 \
  -v "$name-control:/control" node:26-slim sleep infinity >/dev/null
docker cp "$scratch/customer.key" "$name-customer:/tmp/customer.key" >/dev/null
docker cp "$scratch/customer.crt" "$name-customer:/tmp/customer.crt" >/dev/null
docker cp "$scratch/customer.crt" "$name-gateway:/tmp/customer.crt" >/dev/null
docker exec -d "$name-customer" node -e '
  const fs = require("node:fs"), https = require("node:https");
  const path = "/control/customer-menu.sock";
  https.createServer({ key: fs.readFileSync("/tmp/customer.key"), cert: fs.readFileSync("/tmp/customer.crt") },
    (req, res) => res.end("customer-only")).listen(path, () => fs.chmodSync(path, 0o660));
'
customer_answer() {
  docker exec "$name-gateway" sh -ec '
    printf "GET /lunch/en HTTP/1.1\r\nHost: staff.example.test\r\nConnection: close\r\n\r\n" |
      timeout 3 socat - "OPENSSL:10.77.17.2:8443,bind=$1,cafile=/tmp/customer.crt,commonname=staff.example.test,connect-timeout=2"
  ' sh "$1"
}
customer_connected() { customer_answer 10.77.17.1 | grep -q customer-only; }
wait_for customer_connected
if customer_answer 10.77.17.3; then exit 1; fi
docker rm -f "$name-customer" >/dev/null
docker exec --user 10001:10001 "$name-peer" rm /control/customer-menu.sock
if [ -n "$(customer_answer 10.77.17.1 2>/dev/null || :)" ]; then exit 1; fi
connected
printf '%s\n' 'PASS customer HTTPS uses port 8443 and the gateway source; staff stays reachable after customer loss'
docker exec -d "$name-peer" socat TCP4-LISTEN:8444,bind=10.77.17.2,reuseaddr,fork 'SYSTEM:printf forbidden-port'
local_port() { [ "$(docker exec "$name-peer" sh -c 'printf probe | timeout 3 socat - TCP4:10.77.17.2:8444,connect-timeout=1')" = forbidden-port ]; }
wait_for local_port
if docker exec "$name-gateway" sh -c 'printf denied | timeout 3 socat - TCP4:10.77.17.2:8444,connect-timeout=1'; then exit 1; fi
printf '%s\n' 'PASS another source address and another tunnel port are refused'
docker exec -d "$name-gateway" sh -c '
  socat -d -d TCP4:10.77.17.2:443,connect-timeout=2 OPEN:/dev/null,ignoreeof > /tmp/held.log 2>&1
  touch /tmp/held.closed
'
held_ready() { docker exec "$name-gateway" grep -q 'starting data transfer' /tmp/held.log; }
wait_for held_ready
docker exec "$name-peer" rm /control/peer.json
link_gone() { ! docker exec "$name-peer" ip link show wg-cloud >/dev/null 2>&1; }
rules_gone() { [ "$(docker exec "$name-peer" iptables -S INPUT)" = '-P INPUT ACCEPT' ]; }
off() { link_gone && rules_gone; }
wait_for off || {
  left=
  link_gone || left='the wg-cloud interface'
  rules_gone || left="${left:+$left and }the INPUT firewall rules"
  printf '%s\n' "FAIL after peer.json was removed, still present: ${left:-neither now, but one was at the deadline}" >&2
  exit 1
}
wait_for docker exec "$name-gateway" test -f /tmp/held.closed
if request; then exit 1; fi
printf '%s\n' 'PASS removing configuration closes an existing stream and disconnects the peer'
docker cp "$scratch/peer.json" "$name-peer:/control/peer.json" >/dev/null
wait_for connected
docker restart "$name-peer" >/dev/null
wait_for connected
[ "$(docker exec "$name-peer" cat /control/public-key)" = "$peer_key" ]
docker exec "$name-peer" sh -c 'test -s /app/third-party/system/PACKAGES.txt && test -s /app/third-party/system/common-licenses/GPL-2'
docker logs "$name-peer" > "$scratch/peer.log" 2>&1
key_search_status=0
docker exec -i "$name-peer" grep -Fq -f /keys/private-key < "$scratch/peer.log" || key_search_status=$?
[ "$key_search_status" = 1 ]
printf '%s\n' 'PASS reconnect and restart retain the box key; image ships system licence notices'
stack down --remove-orphans
if docker inspect "$name-peer" >/dev/null 2>&1; then exit 1; fi
printf '%s\n' 'PASS the reset down command stops the companion'
