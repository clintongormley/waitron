#!/bin/sh
set -eu
umask 077
control=${1:-/control}
keys=${2:-/keys}
mkdir -p "$control" "$keys"
chmod 700 "$keys"
write_private_key() {
  wg genkey > "$keys/private-key.new"
  mv "$keys/private-key.new" "$keys/private-key"
}
publish_public_key() {
  chmod 600 "$keys/private-key"
  rm -f "$control/public-key.new"
  wg pubkey < "$keys/private-key" > "$control/public-key.new"
  chmod 644 "$control/public-key.new"
  mv "$control/public-key.new" "$control/public-key"
}
if [ ! -f "$control/rotate-key" ]; then
  if [ ! -f "$keys/private-key" ]; then write_private_key; fi
  publish_public_key
fi
proxy=
customer_proxy=
active=
stop_proxy() {
  [ -n "$1" ] || return 0
  kill -TERM "-$1" 2>/dev/null || kill -TERM "$1" 2>/dev/null || :
  wait "$1" 2>/dev/null || :
  kill -TERM "-$1" 2>/dev/null || :
}
stop() {
  stop_proxy "$proxy"
  stop_proxy "$customer_proxy"
  proxy=
  customer_proxy=
  if [ -n "$active" ]; then
    # Deleting the interface first would drop the closing packets the gateway needs to end its streams.
    drain=0
    while [ "$drain" -lt 30 ] && [ -n "$(ss -Htn state established state syn-recv state fin-wait-1 \
      state closing state last-ack state close-wait src "$address" 2>/dev/null)" ]; do
      sleep 0.1
      drain=$((drain + 1))
    done
    ip link del wg-cloud
    iptables -F INPUT
    active=
  fi
}
configure() {
  ip link add wg-cloud type wireguard || return 1
  ip address add "$address/32" dev wg-cloud || return 1
  wg set wg-cloud private-key "$keys/private-key" peer "$gateway_key" \
    endpoint "$endpoint" allowed-ips "$gateway/32" persistent-keepalive 25 || return 1
  iptables -A INPUT -i wg-cloud -s "$gateway/32" -p tcp --dport 443 -j ACCEPT || return 1
  iptables -A INPUT -i wg-cloud -s "$gateway/32" -p tcp --dport 8443 -j ACCEPT || return 1
  iptables -A INPUT -i wg-cloud -j DROP || return 1
  iptables -P FORWARD DROP || return 1
  ip link set wg-cloud up || return 1
  ip route add "$gateway/32" dev wg-cloud || return 1
}
refresh_endpoint() {
  handshake=$(wg show wg-cloud latest-handshakes | awk '{print $2}')
  [ -n "$handshake" ] || return 0
  # Zero means the peer has never answered. Give the first handshake the same grace period.
  if [ "$handshake" = 0 ]; then handshake=$configured_at; fi
  if [ "$(($(date +%s) - handshake))" -ge 180 ]; then
    # Allow a fallback resolver to answer, but bound the delay to the next pairing check.
    if ! timeout 8 wg set wg-cloud peer "$gateway_key" endpoint "$endpoint" 2>/dev/null &&
      [ -z "$lookup_failed" ]; then
      printf '%s\n' tunnel.lookup_failed >&2
      lookup_failed=yes
    fi
  fi
}
trap 'stop; exit 0' TERM INT
trap stop EXIT
while :; do
  if [ -f "$control/rotate-key" ]; then
    stop
    rm -f "$control/public-key"
    write_private_key
    publish_public_key
    rm -f "$control/rotate-key"
    printf '%s\n' tunnel.off
    reported=yes
  fi
  next=
  if [ -f "$control/peer.json" ] && [ "$(wc -c < "$control/peer.json")" -le 2048 ]; then
    next=$(jq -Ssce '
      select(length == 1) | .[0] |
      select(type == "object" and (keys == ["address", "endpoint", "gatewayPublicKey"])) |
      select(.address | type == "string") |
      select(.address | test("^10\\.77\\.(0|[1-9][0-9]{0,2})\\.([1-9][0-9]{0,2})$")) |
      select((.address | split(".")[2] | tonumber) <= 255) |
      select((.address | split(".")[3] | tonumber) >= 2 and (.address | split(".")[3] | tonumber) <= 254) |
      select(.gatewayPublicKey | type == "string") |
      select(.gatewayPublicKey | test("^[A-Za-z0-9+/]{43}=$")) |
      select(.endpoint | type == "string") |
      select(.endpoint | length <= 259) |
      select(.endpoint | test("^[a-z0-9]([a-z0-9.-]*[a-z0-9])?:51820$"))
    ' "$control/peer.json" 2>/dev/null) || next=
  fi
  if [ "$next" != "$active" ]; then
    stop
    if [ -n "$next" ]; then
      address=$(printf '%s' "$next" | jq -r .address)
      gateway=${address%.*}.1
      gateway_key=$(printf '%s' "$next" | jq -r .gatewayPublicKey)
      endpoint=$(printf '%s' "$next" | jq -r .endpoint)
      active=$next
      if configure; then
        configured_at=$(date +%s)
        probe_ticks=0
        lookup_failed=
        probe_failed=
        printf '%s\n' tunnel.configured
      else
        stop
        printf '%s\n' tunnel.off
      fi
    else
      printf '%s\n' tunnel.off
    fi
  elif [ -z "$next" ] && [ -z "${reported:-}" ]; then
    printf '%s\n' tunnel.off
  fi
  reported=yes
  if [ -n "$proxy" ] && ! kill -0 "$proxy" 2>/dev/null; then exit 1; fi
  if [ -n "$active" ]; then
    if [ -z "$proxy" ] && [ -S "$control/staff.sock" ]; then
      setsid socat "TCP4-LISTEN:443,bind=$address,reuseaddr,fork" "UNIX-CONNECT:$control/staff.sock" &
      proxy=$!
    fi
    if [ -n "$customer_proxy" ] &&
        { ! kill -0 "$customer_proxy" 2>/dev/null || [ ! -S "$control/customer-menu.sock" ]; }; then
      stop_proxy "$customer_proxy"
      customer_proxy=
    fi
    if [ -z "$customer_proxy" ] && [ -S "$control/customer-menu.sock" ]; then
      setsid socat "TCP4-LISTEN:8443,bind=$address,reuseaddr,fork,max-children=8" "UNIX-CONNECT:$control/customer-menu.sock" &
      customer_proxy=$!
    fi
    # A data packet starts WireGuard's missing-reply timer when a gateway loses its session.
    if [ "$probe_ticks" -eq 0 ]; then
      refresh_endpoint
      if ! printf x | timeout 1 socat -u - "UDP4-SENDTO:$gateway:9,bind=$address" 2>/dev/null &&
        [ -z "$probe_failed" ]; then
        printf '%s\n' tunnel.probe_failed >&2
        lookup_failed=
        probe_failed=yes
      fi
    fi
    probe_ticks=$(((probe_ticks + 1) % 10))
  fi
  sleep 2 & wait $! || :
done
