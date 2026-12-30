# Cloud tunnel runtime

Pair your box with Cloud and use **Remote access** under **System → Cloud services** to control
the connection. A test box can serve staff HTTPS through a shared Unix socket. With Remote access
on, the production pilot box requests and renews the certificate for its separate customer menu
socket. [Enable the production certificate](../../docs/developers/cloud-connection.md#enable-the-production-guest-menu-certificate)

The normal box Compose file starts the companion. It makes a WireGuard key and waits for the
signed Cloud connection to write `peer.json` in the `tunnel_control` volume. The companion then
opens the tunnel. Each forwarder waits for its own socket. Turning remote access off removes
`peer.json`. On its next poll the companion closes existing connections, waits up to about three
seconds for them to close, and then removes its WireGuard interface. Turning access back on uses the same key and pairing.

The companion stays running while access is off. It keeps its private key in `tunnel_keys` and
its network-admin permission in its own network namespace, including on production boxes.
The app sees the public key and connection settings through `tunnel_control`. Restarting
retains the box key. The terminal command `waitron.sh reset` clears both tunnel volumes.
A reset from Servers keeps the volumes and writes `rotate-key` in `tunnel_control`. So do the
switch from preparation to live sales, a preproduction box preparing to take over in a planned
handover, **Connect again** after Cloud access has ended, **Refresh status** after Cloud has
refused the saved key, **Request reconnection** after a restore from Waitron Cloud, **Get a fresh
reconnection request**, and **Connect to Cloud** after an earlier reconnection request.
The companion stops the old connection, generates a new key and removes the request after
publishing the new public key.

From a checkout with Docker and jq, run the connection smoke test:

```sh
sh scripts/tunnel-container-smoke.sh
```

The test starts a gateway, the Compose companion and a stand-in for the app socket. It checks
that the staff stream recovers within 90 seconds after an idle gateway loses its WireGuard session,
then moves the gateway name to a second address and checks that staff traffic follows without a
restart. It also checks that turning access off closes a held stream and that reconnect and
restart retain the box key.

While the tunnel is on, the peer sends one byte to the gateway's private UDP port 9 on activation
and about every 20 seconds. This gives WireGuard traffic to retry when an idle gateway loses its
session. The gateway needs no listener on that port. If the send fails, the peer logs
`tunnel.probe_failed` once for that configuration and keeps the staff forwarder running. A probe
in progress can delay the next configuration poll by up to one second.

If three minutes pass without a successful WireGuard handshake, the peer looks up the gateway
name again before each probe. A failed lookup leaves the last address in place. The peer logs
`tunnel.lookup_failed` once per configuration if the update fails. Each lookup can
delay the next configuration poll by up to eight seconds in addition to the probe.

The Debian packages' copyright files, licence texts and versions ship in
`/app/third-party/system/`.
