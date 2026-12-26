# A2480 · Installer Wi-Fi and handoff (row 9)

## Reuse search

I searched `scripts/box`, `deploy/box`, the B3 plans and `docs/backlog/box.md` for `hotspot`, `nmcli`, `installer-network` and `WifiBootCopy`. Keep `installer-network.mjs`’s decisions, deadlines and public status and `installer-policy.mjs`’s request IDs. Extract the scan in `network-host.mjs` and profile formatting, loading and activation in `network-change.mjs` as shared helpers. Reuse `network-manager.mjs` for radio selection and bounded commands. Call the helpers directly because the installed join request requires a person and its worker checks encrypted host storage.

The watcher cleared this plan at 00:21 CET on 27 December with three changes. Run commands asynchronously
and test cable arrival during activation. Close, scan and reopen on rescan and after failed joins.
Tell rows 4 and 14 about the installed worker's startup condition in the backlog.

On 27 December at 00:35 CET the watcher cleared one retry of the working profile per fresh
offline search. Minute checks keep the hotspot up. The stick runtime owns crash recovery.

## One pull request · [B3 §§5.3, 5.6 and 7.5](../specs/2026-10-21-b3-usb-installer-design.md)

All module names below are under `scripts/box/`. Write each named case in `installer-wifi.test.mjs` first, see it fail, then implement and rerun with injected commands, a fake clock and temporary directories.

- [ ] **Cable wins, even late.** In new `installer-wifi.mjs`, `createInstallerWifi({now, run, probe})` handles row 8’s `find(requestId)`. Start fresh decisions per request. Probe immediately, on route changes and when directed. Feed `link` and monotonic `tick` events. Only `continue` returns one `{kind: "online", requestId, atMs}` after hotspot cleanup. Row 8 supplies internet checks, including USB tethering, and owns time and download.
- [ ] **No isolation, no hotspot.** In new `installer-hotspot.mjs`, select and scan once before opening, then retain that radio through close and join (network-manager.mjs skips access points). After 60 seconds offline, open `Waitron-Instalar` without a password on 2.4 GHz at `10.42.0.1/24`. Use a temporary NetworkManager profile with client isolation, manual IPv4 and IPv6 off. Install nftables rules first. Drop forwarding both ways and allow only local DHCP, DNS, mDNS for waitron-instalar.local and installer HTTP. Bind dnsmasq to that radio with no upstream and direct names to the page. Close before removing rules, including on failure. Keep minute retries alive without a radio.
- [ ] **Failed join, no internet, then success.** Row 10 reads `networkStatus` throughout. Offer cached WPA-PSK and SAE choices and `join({ssidHex, psk})` only on the active hotspot. Derive security from the scan, validate with `formatWifiRecord`, close the hotspot and try one root-only profile in RAM with autoconnect off. Match request and join IDs. Discard late results and failed profiles. A cable winning mid-join drops the unverified candidate. Reopen on `join-failed` or `no-internet`. Keep only a profile whose own route passed the probe, including across download retries. Check command arguments, logs and status for password leaks.
- [ ] **Only the working network survives.** After verifying the written image, row 14 calls `handoff({root})` on its verified target before unmount. Use `writeFileDurable` for the same auto-connecting profile without an interface binding at `etc/NetworkManager/system-connections/waitron-<uuid>.nmconnection` (0600). Assert matching fields, no file for cable-only and failure on a write error. Leave wifi.json to the installed startup worker (§7.5, deploy/box/build.sh:81, network-change.mjs:316–328, 220, 168–202). Handoff promises only the profile.

Run `pnpm exec vitest run --maxWorkers=2 scripts/box/{installer-wifi,installer-network,network-host,network-change,wifi-boot-copy}.test.mjs`. Update B3 in the backlog with these interfaces for rows 8, 10 and 14. Ask K for NetworkManager with access-point support, dnsmasq, nftables and Avahi. Tests check commands. Row 27 checks radio and packet isolation. No page, new wording, hardware, Mac networking, real disk, signing or publishing.

```
Land-check:
product: 320-450
tests: 250-360
files:
- docs/backlog.md
- docs/backlog/box.md
- scripts/box/installer-wifi.mjs
- scripts/box/installer-hotspot.mjs
- scripts/box/network-host.mjs
- scripts/box/network-change.mjs
- scripts/box/installer-wifi.test.mjs
- docs/superpowers/plans/2026-12-27-a2480-installer-wifi.md
```
