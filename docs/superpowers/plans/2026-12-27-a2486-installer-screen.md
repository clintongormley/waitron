# A2486 · USB installer on the box · K row 11

## Reuse search

- `rg 'installerStatus|nextInstallerStep|networkStatus|installerReturn|formatInstallerNotice' scripts/box deploy/box` found the decisions in `installer-policy.mjs` and `installer-network.mjs`. Keep both. Keep the serial console in `installer-return.mjs` separate. Its key only pauses return and its notice has no hardware reading.
- `rg 'renderBoxPage|qrSvg|dangerIconMarkup' ~/waitron-campaign-p/designs/a2486-2/source/shoot.mts` found P's use of the shared box shell, QR code and warning. Reuse all three. The serial console in the emulator image is separate.

## Current design

Use lane P's `designs/a2486-2/source/shoot.mts` and builder notes for [B3 §§5 and 7.7](../specs/2026-10-21-b3-usb-installer-design.md). The October 26 design established the graphical screen. The watcher cleared this plan with changes on December 27 at 01:13 CET. On December 27 the owner chose one language at 11:11 and accepted the redraw with changes at 11:37. The watcher at 11:46 directed E to use P’s source/words.mts. A2511 owns Continue on an unlocked disk and the §7.7 change.

## Pieces used

- Build one local page with `renderBoxPage` from `apps/server/src/guide-pages.ts`, `qrSvg` from `packages/shared/src/qr.ts` and `dangerIconMarkup("warning")` from `packages/ui-core/src/danger-icon-paths.ts`. Use P’s single-language layout for progress, countdown, protection, return and stops.
- At stick build time bundle the renderer with the installer using `scripts/bundle-node.mjs`. K supplies the real decisions and starts the page in F's A2481 Chromium session. The watcher confirmed the launcher on December 27 at 01:21 CET.
- Watcher, December 27 at 01:31 CET. Row 11 keeps the 24 pictures and never asks for a master key. The keyboard reinstall step in row 13 offers the optional key prompt and calls lane G’s A2487 command to show the last sale and the number of unsent records.

## Finish and checks

- [x] In `installer-screen.mjs` use the public policy and current network status. Keep the venue tag local. Include blank or Windows (including BitLocker), keyboard presence and a failed start. Check real decisions, removal, retries, deadlines, hardware refusals and return with reinstall blocked. Keep timing rules in policy.
- [x] Watcher, December 27 at 01:22 CET. Removing the stick during the 15-second return starts the installed disk immediately. For an internal stop, use picture 24 unless the policy confirms writing had yet to begin.
- [x] In `installer-screen.test.mjs` check a table of states against the approved words, venue name escaping, Live and the USB line. Run `pnpm exec vitest run --maxWorkers=2 scripts/box/installer-screen.test.mjs`. Inspect both themes at 1920×1080, 1280×800 and 1280×720 and obtain P's read. P requested fixes on December 27.

Use BOX_LANGUAGES and the staged Basque label. Start in Spanish. Show the chooser with keyboard, mouse or touch. Check that arrows wrap and clicks change language without stopping or resetting the countdown. Other keys on 06 and 18 activate the displayed action.

No phone layout, erase word, typed name, stopped choices, disk writes or launcher changes. Update both B3 backlog entries separately after landing if another PR touches them.

Land-check:
product: 260-340
tests: 200-280
files:
- docs/backlog.md
- docs/backlog/box.md
- docs/superpowers/plans/2026-12-27-a2486-installer-screen.md
- docs/superpowers/specs/2026-10-21-b3-usb-installer-design.md
- scripts/box/installer-policy.mjs
- scripts/box/installer-policy.test.mjs
- scripts/box/installer-screen.mjs
- scripts/box/installer-screen.test.mjs
- scripts/box/installer-page.mts
- scripts/changed-scope.mjs
- scripts/box/i18n/installer-page.mjs
- scripts/box/installer-hotspot.mjs
- scripts/box/installer-network.mjs
- apps/server/src/guide-pages.ts
- apps/server/src/html-page-tokens.ts
- apps/server/src/installer-page.browser.test.ts
- docs/superpowers/plans/2026-11-03-b3-3-installer-policy.md
- scripts/box/installer-presentation.test.mjs
