# B3-REAL · Piece 7 · Check the release before writing

## Reuse search

`rg -n 'signReleaseList|verifyReleaseList|readSignedPayload|release-checked' scripts/box scripts/release`
found the container list lacks disk and installer fields (`scripts/box/release-list.mjs:49–89`).
Keep its format and the upgrade files in `deploy/waitron.sh:1130–1139`. Reuse `readSignedPayload`
for a separate installer document as [A950 proposes](2026-11-18-a950-signed-release-file.md).

Unlike B3 §14’s single list, a separate document keeps installed boxes’ strict field check working
(`deploy/waitron.sh:1248`, `release-list.mjs:50`). Export `versionFromTag` from `verify-release.mjs` for both.
Keep installer-only logic in the new module. Export only the shared signature reader from `release-list.mjs`.

**Current design.** Lane K `questions.md`, 26 December, watcher 22:40, “Piece 7 is released.” Owner at 22:40, “The whole list first”.
[B3 §§5.4, 13–14 and 18](../specs/2026-10-21-b3-usb-installer-design.md) and
[A940 §5](../specs/2026-10-21-a940-declaracion-responsable-design.md) apply. Piece 8 sets the
clock and fetches the latest stable GitHub Release over the venue network. Check its documents
before requesting the compressed disk. Stop on a bad release without trying an older one.

## Pieces used and named cases · about 200 product and 300 test lines

- [ ] **The publisher and stick agree on the same disk.** In `scripts/box/installer-release.mjs`,
  add `buildInstallerRelease(release, disk, minimumInstaller)` and `verifyInstallerRelease(bytes, keys)`.
  Share one check for exactly `format: 1`, `kind: "installer"`, stable `version` without `v`, 40-digit lowercase hex
  `sourceSha`, `platform: "linux/amd64"`, positive safe integer `minimumInstaller`, `asset: "waitron-disk"`,
  integer `size` (at least one byte, under 2 GiB) and `sha256` (64 lowercase hex digits).
  Build the unsigned fields in that order, streaming to measure and hash the final compressed bytes.
  Piece 29 will use `signPayload` in `release-list.mjs` and verify `waitron-installer.json` before publication.
- [ ] **Stick 1 accepts minimum 1 and stops at 2.** In the same new module,
  build `INSTALLER_VERSION = 1` into the stick. Raise it for new disk layouts.
  `checkInstallerRelease(tag, list, document, keys)` requires two distinct built-in public keys.
  Either can verify each document. Limit each to 16 KiB and verify the exact signed bytes before
  parsing. Match `verifyReleaseList` on `waitron-release.json` to the selected tag and the installer
  document to that version, commit and platform. Both builder and reader cap the release version
  at 32 characters for `scripts/box/installer-policy.mjs:64,143–149`. If the signed minimum exceeds the stick’s
  number, before strict format and field checks but after matching signed kind, identity and valid minimum, return `installer-too-old` with that version. Otherwise leave `releaseVersion` null.
  Test a future extra field with minimum 2 and with 1 (strict refusal). All other document or key errors,
  including oversize, invalid encoding, JSON or version length, give `signature`. Piece 8 adds `kind: "release-checked"`,
  `atMs` and the original `requestId` to the final `{outcome, releaseVersion}`. Stream errors give `unavailable`.
  Piece 8 handles a rejected disk buffer allocation separately from network retries.
  Piece 8 packages both keys from `deploy/box/release-keys/`.
- [ ] **Only the checked bytes reach the writer.** On success give piece 8 the signed asset name
  and a one-use `checkDisk(chunks)`. Copy incoming bytes into one private buffer of the signed
  size. At end of input require that exact length and SHA-256 of the retained bytes for `verified`.
  Keep the buffer behind a one-use reader for piece 14, tied to this download request until
  `write-owned-target`. Never reopen a path or fetch again. Discard on cancellation or retry.
- [ ] In `scripts/box/installer-release.test.mjs` pass the builder’s output through the reader.
  Verify real signatures with current and spare test keys created in memory for each test and discarded afterwards.
  Refuse missing, duplicate or foreign keys, changed payload, wrong kind, malformed fields,
  prerelease and tag or commit mismatch (`signature`). Test 32 and 33 characters and both size limits on fields only, using tiny downloads.
  Check short input (`truncated`), excess (`too-large`) and a changed byte (`checksum`).
  Require no disk request on document failure and no reader on any failure. Change the source
  after success and require the original bytes once.

## Finish and omissions

After Claude review and watcher clearance, run `pnpm exec vitest run --maxWorkers=2 scripts/box/installer-release.test.mjs`
before and after each change. Check the expected failure and passing counts. Leave drives to 2–3,
network and retries to 8, writes to 14 and real signature checks on published assets to 29.
Piece 25 owns the declaration inside the checked image. Piece 29 supplies the stable signed candidate for qualification.
Update B3 in both backlog files with what remains unconnected.
Only tests may create keys and sign test documents (watcher, 26 December 23:14). No release keys, release signing, publication, devices, rehearsal or screen changes here. Use signed-off
commits, `finish-branch` and the lane K landing request.

Land-check:
product: 150-245
tests: 245-355
files:
- docs/backlog.md
- docs/backlog/box.md
- scripts/box/verify-release.mjs
- docs/superpowers/plans/2026-12-26-k-b3-release-check.md
- scripts/box/release-list.mjs
- scripts/box/installer-release.mjs
- scripts/box/installer-release.test.mjs
