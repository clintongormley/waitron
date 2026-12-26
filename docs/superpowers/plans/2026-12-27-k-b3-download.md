# B3-REAL · Row 8 · Download the newest verified disk over cable

## Reuse search

`rg -n 'networkDevices|NTPSynchronized|readKeys|checkInstallerRelease|release-checked' scripts/box deploy/box`
on piece 7 (`3e6723ef5e`) found the device list in `network-manager.mjs:27–60`, clock checks in
`waitron-box.sh:130–145` and the [release check](2026-12-26-k-b3-release-check.md) in
`installer-release.mjs:91–141`. Keep `installer-network.mjs` and `installer-policy.mjs:396–444`
in charge of fallback, retries and permission to write.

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
  Return the interface name that reached `api.github.com:443` within five seconds, or null.
  Bind the connection to that interface, send no data and close sockets. Test late and second
  cables, Wi-Fi alone, local-only addresses, no route and timeout. E owns the one-minute fallback.
- [ ] **Network time precedes HTTPS** · New `installer-clock.mjs` and matching test.
  Use the modification time of `/usr/lib/clock-epoch` as `clockFloorMs`. On `set-clock`,
  start systemd-timesyncd and allow 60 seconds for a sync this boot. At or above the floor,
  write the battery clock with `hwclock --systohc --utc`. Return `clock-set` with `ok` and `utcMs`.
  Test equality. One millisecond early, timeout or failed write gives false and null, no fetch
  and a network recheck after one minute. Never ask for a time zone.
- [ ] **One stable tag, both signatures before disk** · New `installer-download.mjs` and matching test.
  On `download`, read Waitron’s GitHub `releases/latest` once per attempt (256 KiB maximum).
  Reject draft and prerelease flags. Validate the tag with `versionFromTag` and `isStableVersion`.
  Build fixed URLs for that tag’s `waitron-release.json` and `waitron-installer.json` (16 KiB each).
  Set deadlines through the last byte. Check certificates and restrict HTTPS redirects as in `scripts/a799/fetch.mjs:241–251`.
  Export `readKeys` from `verify-release.mjs`. Give `checkInstallerRelease` the tag, exact bytes and both keys.
  Test bad redirects, oversized documents, mismatches and old sticks. Never request the disk on failure or try an older release.
- [ ] **Only the matching write gets the bytes** · Stream `waitron-disk` from that tag into `checkDisk`.
  Return `release-checked` with piece 7’s `outcome` and `releaseVersion`. Both replies echo
  `requestId` with steady elapsed milliseconds for `atMs`. Test the policy’s 60-second network
  retry for `unavailable` or `truncated` without resetting the clock. A bad checksum, excess bytes
  or failure to reserve memory stops the attempt without retry. Extend `installer-release.test.mjs`
  with its existing fixture. Keep `read` outside the event. Release the bytes once on
  `write-owned-target` with matching `state.requestId`, immediately for typed confirmation or
  after 60 seconds unattended. Cancellation, stale replies and retries leave no reader.
- [ ] **Stick inputs** · Require both keys from `/opt/waitron-host/release-trust`
  (`deploy/box/build.sh:67–75`). Test either key missing and a missing clock floor.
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
