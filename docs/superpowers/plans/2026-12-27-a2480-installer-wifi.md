# A2480 · Installer Wi-Fi and handoff (row 9)

## Reuse search

I searched `scripts/box`, `deploy/box`, the B3 plans and `docs/backlog/box.md` for `hotspot`, `nmcli`, `installer-network` and `WifiBootCopy`. Keep `installer-network.mjs`’s decisions, deadlines and public status and `installer-policy.mjs`’s request IDs. Extract the scan in `network-host.mjs` and profile formatting, loading and activation in `network-change.mjs` as shared helpers. Reuse `network-manager.mjs` for radio selection and bounded commands. Call the helpers directly because the installed join request requires a person and its worker checks encrypted host storage.

## One pull request · [B3 §§5.3, 5.6 and 7.5](../specs/2026-10-21-b3-usb-installer-design.md)

All module names below are under `scripts/box/`. Write each named case in `installer-wifi.test.mjs` first, see it fail, then implement and rerun with injected commands, a fake clock and temporary directories.

- [ ] **Cable wins, even late.** In new `installer-wifi.mjs`, `createInstallerWifi({now, run, probe})` handles row 8’s `find(requestId)`. Start fresh decisions per request. Probe immediately, on route changes and when directed. Feed `link` and monotonic `tick` events. Only `continue` returns one `{kind: "online", requestId, atMs}` after hotspot cleanup. Row 8 supplies internet checks, including USB tethering, and owns time and download.
- [ ] **No isolation, no hotspot.** In new `installer-hotspot.mjs`, scan before taking the radio. After 60 seconds offline, open `Waitron-Instalar` without a password on 2.4 GHz at `10.42.0.1/24`. Use a temporary NetworkManager profile with client isolation, manual IPv4 and IPv6 off. Install nftables rules first. Drop forwarding both ways and allow only local DHCP, DNS and installer HTTP. Bind dnsmasq to that radio with no upstream and direct names to the page. Close before removing rules, including on failure. Keep minute retries alive without a radio.
- [ ] **Failed join, no internet, then success.** Row 10 reads `networkStatus` throughout. Offer cached scan choices and `join({ssidHex, psk})` only on the active hotspot. Derive security from the scan, validate with `formatWifiRecord`, close the hotspot and try one root-only profile in RAM. Match request and join IDs. Discard late results and failed profiles. Reopen on `join-failed` or `no-internet`. Keep only a profile whose own route passed the probe, including across download retries. Check command arguments, logs and status for password leaks.
- [ ] **Only the working network survives.** After verifying the written image, row 14 calls `handoff({root, inspectBootMount})` on its verified target before unmount. Use `writeFileDurable` for the same auto-connecting profile under `etc/NetworkManager/system-connections/` (0600). Use `decideWifiBootCopy` and `createWifiBootCopyPublisher` for `boot/waitron-recovery/wifi.json`. Assert matching fields, neither file for cable-only and no completion on unsafe mounts or publication failure.

Run `pnpm exec vitest run --maxWorkers=2 scripts/box/{installer-wifi,installer-network,network-host,network-change,wifi-boot-copy}.test.mjs`. Update B3 in the backlog with the tested boundary. K owns packaging and the rig. Row 27 proves radio and packet isolation. No page, new wording, hardware, Mac networking, real disk, signing or publishing.

```
Land-check:
product: 350-470
tests: 270-380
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
