# A2486 · USB installer on the box · K row 11

## Reuse search

- `rg 'installerStatus|nextInstallerStep|networkStatus|installerReturn|formatInstallerNotice' scripts/box deploy/box` found the decisions in `installer-policy.mjs` and `installer-network.mjs`. Keep both. Keep the serial console in `installer-return.mjs` separate. Its key only pauses return and its notice has no hardware reading.
- `rg 'renderBoxPage|box-languages|formLine' apps/server/src` found the plain box page. Defer that choice. `deploy/box/firmware-image.sh:22-27` starts a serial console. K and the watcher must confirm the display before we choose a renderer.

## Current design

- The owner approved [B3 §§5–5.6 and 7.7](../specs/2026-10-21-b3-usb-installer-design.md) with changes on 26 October 2026. Historical pictures 1 (unattended status), 2 (return), 3 right (network wait) and 4 (removal) are in `3ef533f4fe^:docs/backlog/mockups/b3-usb-installer/`. Set aside the earlier setup-code views and picture 3’s phone form.
- [Current drawings](../../../DESIGN.md#screens-with-no-approved-drawing) has no installer entry. **Before any visible work**, the watcher needs P to confirm frames 1–4 for local use and obtain owner approval for missing views and words in both languages. Cover no disk, multiple disks, unavailable security chip (TPM), Secure Boot off or in setup mode, return with reinstall blocked, pause, retries and other stops. Check every progress and removal line. Use only owner-seen wording, with box/servidor and no next-step advice in refusals.

## Pieces used
- Reuse the public stage, network and refusal data for row 10. Only the local view reads the policy’s checked venue tag on return. Share approved words in `scripts/box/i18n/installer.mjs` with the console where they match.
- P chooses the persistent stop notice, progress, countdown, warning and language switch. A form error that clears on input cannot serve as a persistent stop. Check even existing console text, durations and replacements for obsolete §5.4 and §7.7 instructions with the owner. Off and setup mode share one Secure Boot refusal.

## Finish and checks

The watcher cleared states and reasons with tests at 01:06 on 27 December. K can feed real decisions into a pure function in `installer-screen.mjs`. For each behaviour see the assertion fail, implement and rerun `pnpm exec vitest run --maxWorkers=2 scripts/box/installer-screen.test.mjs`.

- [ ] Use `installerStatus` and only current `networkStatus`. Check the reported stage and reason, stale network failures after reconnect, affected release, remaining wait and early, allowed and required USB removal. Never promise removal after the stick is out.
- [ ] Show disk refusal and hardware reason together. Keep the local warning and reinstall block distinct from automatic return through the key pause. Check an unknown tag, Live, no leaking identifiers and no protection claim without a reading. Leave timing and fault precedence tests with policy.
- [ ] **Wait for watcher clearance, P’s frames and owner-approved words.** Confirm the display with K. Cover the erase word, reinstall, countdown and stopped choices without offering inactive controls. Test Spanish first, English in one tap without sending a policy key or resetting deadlines, literal names and persistent stops. Inspect both themes at 390 and 1280 px and obtain P’s read.

Rows 10 and 12–15 own phone access, inspection, erase controls, integration, writing and restart. No image, rig or hardware changes. No usable box display until integration.


Update the B3 entry in both backlog files. If another open PR touches that entry, follow the watcher’s 23 December rule for a separate docs update after landing.

Land-check:
product: 260-340
tests: 365-455
files:
- docs/backlog.md
- docs/backlog/box.md
- docs/superpowers/plans/2026-12-27-a2486-installer-screen.md
- scripts/box/installer-screen.mjs
- scripts/box/installer-screen.test.mjs
- scripts/box/i18n/installer.mjs
- scripts/box/installer-presentation.test.mjs
