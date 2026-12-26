# B3-REAL · Row 8 · Download the newest verified disk over cable

## Reuse search

`rg -n 'networkDevices|NTPSynchronized|readKeys|checkInstallerRelease|release-checked' scripts/box deploy/box`
on piece 7 (`3e6723ef5e`) found the device list in `network-manager.mjs:27–60`, clock checks in
`waitron-box.sh:130–145` and the [release check](2026-12-26-k-b3-release-check.md) in
`installer-release.mjs:91–141`. Keep `installer-network.mjs` and `installer-policy.mjs:396–444`
in charge of fallback, retries and permission to write. Reuse the box’s curl options
(`upgrades/cli.mjs:146–173`). Its buffered command cannot stream the disk.

## Usable result

[B3 §§5, 14 and 18](../specs/2026-10-21-b3-usb-installer-design.md) · Give the installer a cable
check, network time and one verified compressed disk in memory.
Lane E owns `find(requestId)`, `online`, Wi-Fi and the hotspot. Supply its `probe` callback
(`installer-wifi.mjs:53–67` at 51af52a880). K connects the runtime separately.
Emulator only. No screens, desktop programs, drives, signing or publication.

## Focused cases by responsibility

After Claude review and watcher clearance, use fake commands, clocks, sockets and streams.
`pnpm exec vitest run --maxWorkers=2 scripts/box/<file>.test.mjs -t '<case>'`.
Watch each case fail as expected, implement the minimum, then rerun its file and check the count.

- [ ] **Cable reaches the release host** · New `installer-cable.mjs` and matching test.
  Use `networkBus` and `networkDevices` for active Ethernet (including USB tethering) then Wi-Fi.
  Before time sync, use curl with `--interface if!NAME` and a five-second limit per port.
  Probe with HTTP HEAD to github.com, accepting only a redirect to the same host over HTTPS.
  Never follow it or use its result for a download. Return the working name or null.
  Test cable winning over Wi-Fi, second cable, Wi-Fi alone, portal login and timeout.
  A proxy imitating that redirect can still prevent E’s fallback. Check the redirect in rehearsal.
- [ ] **Network time precedes HTTPS** · New `installer-clock.mjs` and matching test.
  Use the modification time of `/usr/lib/clock-epoch` as `clockFloorMs`. On `set-clock`,
  start systemd-timesyncd and allow 60 seconds for `/run/systemd/timesync/synchronized`
  and `NTPSynchronized=yes` (`waitron-box.sh:18,143`). Return `clock-set` with `ok` and `utcMs`.
  Test sync and timeout (false and null). Leave the floor comparison to the policy.
  Pending watcher decision on §5.4, move the explicit UTC battery write to row 14 after
  successful imaging so an abandoned installation does not explicitly change it.
- [ ] **One stable tag, both signatures before disk** · New `installer-download.mjs` and matching test.
  On `download`, read the redirect from Waitron’s GitHub `releases/latest` once per attempt.
  Require its exact HTTPS repository tag path and apply `versionFromTag` and `isStableVersion`.
  Build fixed URLs for that tag’s `waitron-release.json` and `waitron-installer.json` (16 KiB each).
  Use verified HTTPS only, 15 seconds to connect, 60 seconds for small replies, a 60-second
  stall limit for the disk. Transport and HTTP failures including 403 and 404 give `unavailable`.
  The bare repository releases page means `unavailable`. Any other invalid latest redirect,
  bad tag or oversized signed document gives `signature`.
  Export `readKeys` from `verify-release.mjs`. Give `checkInstallerRelease` the tag, exact bytes and both keys.
  Test bad redirects, oversized documents, mismatches and old sticks. Never request the disk on failure or try an older release.
- [ ] **Only the matching write gets the bytes** · Stream `waitron-disk` from that tag into `checkDisk`.
  Return `release-checked` with piece 7’s `outcome` and `releaseVersion`. Both replies echo
  `requestId` with steady elapsed milliseconds for `atMs`. Require curl success at stream end.
  Test interrupted streams and failed allocation (stop, never a network retry).
  Extend `installer-release.test.mjs` with its existing fixture. Keep `read` outside the event.
  Release it once on `write-owned-target` with matching `state.requestId`. Test disposal on
  power-off, other terminal decisions, cancellation, stale replies and retries.
- [ ] **Stick inputs** · Require both keys from `/opt/waitron-host/release-trust`
  (`deploy/box/build.sh:67–75`). Test either missing key gives `signature` and a missing
  floor fails initialisation before creating policy state.
  Update both B3 backlog entries. Row 3 owns staging the modules, checking both keys,
  stamping the build floor and including the clock tool in the shared recipe.

Estimate 310 product lines and 440 test lines.

Land-check:
product: 260-360
tests: 380-500
files:
- docs/backlog.md
- docs/backlog/box.md
- docs/superpowers/plans/2026-12-27-k-b3-download.md
- scripts/box/installer-cable.mjs
- scripts/box/installer-cable.test.mjs
- scripts/box/installer-clock.mjs
- scripts/box/installer-clock.test.mjs
- scripts/box/installer-download.mjs
- scripts/box/installer-download.test.mjs
- scripts/box/installer-release.test.mjs
- scripts/box/verify-release.mjs
